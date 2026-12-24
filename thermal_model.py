"""Тепловая модель. Все расчёты ведутся в секундах, джоулях и ваттах."""
from dataclasses import dataclass, replace
from collections import deque

import numpy as np

GRID = (6, 5, 4)
DT = 60.0  # период ПИД
EULER_STEP = 1.0  # максимальный шаг теплового баланса, с
WALL_U = 0.8       # Вт/(м²·К), учебное значение для наружных стен
AIR_MIXING = 12.0   # Вт/(м·К), эффективный перенос между центрами ячеек
RADIATOR_U = 18.0  # Вт/(м²·К), эффективная отдача радиатора
AIR_CAPACITY = 1.204 * 1007  # Дж/(м³·К): плотность × удельная теплоёмкость воздуха
RADIATOR_CAPACITY = 100_000  # Дж/(м³·К), по внешнему объёму корпуса
TOLERANCE = 0.3    # °C: допустимое отклонение к сроку


def interpolation(points, cell):
    """Индексы и веса восьми соседних центров для каждой точки."""
    coord = np.clip(np.asarray(points) / cell - .5, 0, np.array(GRID)-1)
    lower = np.minimum(coord.astype(int), np.array(GRID)-2)
    fraction = coord-lower
    corners = np.array(list(np.ndindex(2,2,2)))
    indices = np.ravel_multi_index(np.moveaxis(lower[...,None,:]+corners,-1,0), GRID)
    weights = np.prod(np.where(corners, fraction[...,None,:], 1-fraction[...,None,:]), axis=-1)
    return indices,weights


def surface_exchange(origin, size, cell):
    """Площадь открытых граней, распределённая по ближайшим ячейкам воздуха."""
    total = np.zeros(np.prod(GRID))
    for axis in range(3):
        others = [i for i in range(3) if i != axis]
        # При больших гранях увеличиваем число проб, чтобы не пропускать ячейки.
        count = [max(4,int(np.ceil(4*size[i]/cell[i]))) for i in others]
        plane = np.indices(count).reshape(2,-1).T
        points = np.tile(origin, (len(plane),1))
        points[:,others] += (plane+.5)/count * size[others]
        for upper in ((1,) if axis == 2 else (0,1)):
            points[:,axis] = origin[axis]+upper*size[axis]
            indices,weight = interpolation(points,cell)
            area = np.prod(size[others])/len(points)
            np.add.at(total,indices.ravel(),(weight*area).ravel())
    return total


@dataclass(frozen=True)
class Settings:
    room: tuple = (4., 3., 2.6)
    radiator: tuple = (.6, .25, .65)
    radiator_xy: tuple = (.2, .5)  # доли доступного диапазона на полу
    sensor_xyz: tuple = (.8, .5, .42)  # доли размеров комнаты
    outdoor: float = 5.
    initial: float = 18.
    target: float = 22.
    minutes: float = 90.
    max_power: float = 1500.
    noise: float = 0.

    def __post_init__(self):
        for values, n in [(self.room, 3), (self.radiator, 3),
                          (self.radiator_xy, 2), (self.sensor_xyz, 3)]:
            if len(values) != n or not np.all(np.isfinite(values)):
                raise ValueError('Проверьте размеры и координаты.')
        if not all(2 <= x <= 12 for x in self.room):
            raise ValueError('Размеры комнаты: от 2 до 12 м.')
        if not all(.1 <= x <= 2 and x < r for x, r in zip(self.radiator, self.room)):
            raise ValueError('Размеры радиатора: от 0,1 до 2 м, меньше комнаты.')
        if not all(0 <= v <= 1 for v in (*self.radiator_xy, *self.sensor_xyz)):
            raise ValueError('Координаты должны находиться внутри комнаты.')
        if np.prod(self.radiator) > .05*np.prod(self.room):
            raise ValueError('Корпус занимает более 5 % объёма комнаты.')
        origin = np.r_[np.array(self.radiator_xy)*(np.subtract(self.room,self.radiator)[:2]),0.]
        point = np.multiply(self.sensor_xyz,self.room)
        if np.all(point >= origin) and np.all(point <= origin+self.radiator):
            raise ValueError('Датчик попадает в корпус. Измените положение или высоту.')
        for v, lo, hi, label in [
            (self.outdoor, -40, 40, 'Улица'), (self.initial, 5, 40, 'Начальная температура'),
            (self.target, 5, 40, 'Цель'), (self.minutes, 1, 480, 'Срок'),
            (self.max_power, 100, 2500, 'Мощность'), (self.noise, 0, 2, 'Шум'),
        ]:
            if not lo <= v <= hi:
                raise ValueError(f'{label}: от {lo:g} до {hi:g}.')


class Room:
    def __init__(self, settings):
        self.s = settings
        room, rad = np.array(settings.room,float), np.array(settings.radiator,float)
        self.cell = room / GRID
        self.indices = list(np.ndindex(GRID))
        size = len(self.indices) + 1
        self.radiator_origin = np.r_[np.array(settings.radiator_xy) * (room - rad)[:2], 0.]
        self.sensor = np.array(settings.sensor_xyz) * room
        self.centers = (np.asarray(self.indices)+.5)*self.cell

        # Один и тот же поток с разными знаками для двух соседних тел.
        network = np.zeros((size, size))
        self.loss = np.zeros(size)

        def connect(i, j, conductance):
            network[i, i] -= conductance
            network[j, j] -= conductance
            network[i, j] += conductance
            network[j, i] += conductance

        areas = np.prod(self.cell) / self.cell
        self.radiator_area = surface_exchange(self.radiator_origin,rad,self.cell)
        for i, index in enumerate(self.indices):
            for axis in range(3):
                if index[axis] + 1 < GRID[axis]:
                    adjacent = list(index)
                    adjacent[axis] += 1
                    j = np.ravel_multi_index(tuple(adjacent),GRID)
                    connect(i,j,AIR_MIXING*areas[axis]/self.cell[axis])
                if axis < 2 and index[axis] in (0, GRID[axis] - 1):
                    self.loss[i] += WALL_U * areas[axis]
            if self.radiator_area[i] > 0:
                connect(i,size-1,RADIATOR_U*self.radiator_area[i])

        self.capacity = np.r_[np.full(size-1, AIR_CAPACITY * np.prod(self.cell)),
                             RADIATOR_CAPACITY * np.prod(rad)]
        self.network = network - np.diag(self.loss)
        # При таком шаге ни одна ячейка не отдаёт за шаг больше
        # своего избытка тепла относительно всех соседей и улицы.
        self.limit = float(np.min(self.capacity / -self.network.diagonal()))
        self.max_step = min(EULER_STEP, 0.9 * self.limit)
        self.set_sensor(settings)

    def set_sensor(self, settings):
        self.s = settings
        self.sensor = np.array(settings.sensor_xyz)*settings.room
        indices,weights = interpolation(self.sensor,self.cell)
        self.zone = np.zeros(len(self.capacity))
        np.add.at(self.zone, indices, weights)

    def radiator_heat(self, state):
        """Тепловой поток от корпуса в воздух, Вт; отличается от электрического входа."""
        t = self.temperatures(state)
        return float(RADIATOR_U * self.radiator_area @ (t[-1]-t[:-1]))

    def sample(self, points, state):
        indices,weights = interpolation(points,self.cell)
        return (self.temperatures(state)[indices]*weights).sum(axis=-1)

    def temperatures(self, state):
        return state.copy()

    def from_temperatures(self, temperatures):
        return temperatures.copy()

    def initial_state(self):
        return np.full(len(self.capacity), self.s.initial, dtype=float)

    def predict(self, state, seconds, power, weather_offset=0.):
        """Явный Эйлер. Все потоки рассчитаны по прежним температурам."""
        if seconds == 0:
            return state.copy()
        steps = int(np.ceil(seconds / self.max_step))
        dt = seconds / steps
        factor = dt / self.capacity
        sources = self.loss * (self.s.outdoor + weather_offset + 273.15)
        sources[-1] += power
        network = self.network
        t = state + 273.15
        for _ in range(steps):
            net_watts = network @ t + sources
            t = t + net_watts * factor
        return t - 273.15

    def bounds(self, state, seconds):
        low = self.zone @ self.predict(state, seconds, 0)
        high = self.zone @ self.predict(state, seconds, self.s.max_power)
        return float(low), float(high)


class Simulation:
    """ПИД с прогнозом по состоянию модели и компенсацией потерь."""
    def __init__(self, settings=Settings(), seed=42, gains=(2000., .01, 12000.)):
        self.gains = gains
        self.weather_offset = 0.
        self.room = Room(settings)
        self.state = self.room.initial_state()
        self.deadline = 60 * settings.minutes
        self.time = 0.
        self.rng = np.random.default_rng(seed)
        self.history = deque(maxlen=481)
        self.replan()
        self._record(0.)

    def replan(self):
        r = self.room
        self.derivative = self.integral = self.bias = 0.
        self.prev_error = None
        self.in_band = None
        if not self.time:
            self.energy = 0.
        # Установившееся превышение температуры над уличной при 1 Вт.
        unit = np.zeros_like(self.state)
        unit[-1] = 1.
        self.gain = float(r.zone @ np.linalg.solve(-r.network, unit))
        # Ограничение усиления при сильной реакции датчика на импульс.
        distance = np.linalg.norm(r.sensor - r.radiator_origin - .5*np.array(r.s.radiator))
        self.horizon = DT * max(6, round(2.5 * distance))
        zero = np.zeros_like(unit)
        pulse = r.predict(zero, DT, 1., -r.s.outdoor)
        sensitivity = float(r.zone @ r.predict(pulse, self.horizon, 0., -r.s.outdoor))
        self.scale = .84 / max(.84, self.gains[0]*sensitivity)
        self.low, self.high = r.bounds(self.state, max(0, self.deadline-self.time))

    def reference(self, time):
        return self.room.s.target

    def move(self, **changes):
        settings = replace(self.room.s, **changes)
        if changes.keys() == {'sensor_xyz'}:
            self.room.set_sensor(settings)
        else:
            new_room = Room(settings)
            self.state = new_room.from_temperatures(self.room.temperatures(self.state))
            self.room = new_room
        self.replan()
        self._record(self.history[-1][-1])

    def _record(self, power):
        actual = float(self.room.zone @ self.state)
        self.reading = actual + self.rng.normal(0, self.room.s.noise)
        reference = self.reference(self.time)
        if abs(actual-self.room.s.target) > TOLERANCE:
            self.in_band = None
        elif self.in_band is None:
            self.in_band = self.time/60
        self.history.append((self.time / 60, actual, self.reading, reference, power))

    def step(self):
        room = self.room
        tracking = self.time < self.deadline
        seconds = min(DT, self.deadline - self.time) if tracking else DT
        reference = self.reference(self.time)
        kp, ki, kd = (g*self.scale for g in self.gains)
        outside = room.s.outdoor + self.weather_offset
        hold = float(np.clip((reference-outside)/self.gain, 0., room.s.max_power))
        future = room.predict(self.state, self.horizon, hold, self.weather_offset)
        # В симуляторе известны все температуры. Сглаживаем расхождение
        # показания и модели, а не физическую динамику воздуха.
        residual = self.reading - float(room.zone @ self.state)
        self.bias = .9*self.bias + .1*residual
        error = reference - float(room.zone @ future) - self.bias
        # P — текущая ошибка; I — накопленная; D — изменение ошибки.
        rate = 0. if self.prev_error is None else (error - self.prev_error) / self.last_dt
        self.last_dt = seconds
        self.derivative = .8 * self.derivative + .2 * rate
        self.prev_error = error
        proposed = self.integral + ki * error * seconds
        correction = hold + kp * error + kd * self.derivative
        raw = correction + proposed
        if 0 <= raw <= room.s.max_power or (raw < 0 < error) or (raw > room.s.max_power and error < 0):
            self.integral = proposed
        power = float(np.clip(correction + self.integral, 0, room.s.max_power))
        self.state = room.predict(self.state, seconds, power, self.weather_offset)
        self.energy += power * seconds / 3_600_000
        self.time += seconds
        self._record(power)
        return self.history[-1]
