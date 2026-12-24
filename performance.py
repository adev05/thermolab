"""Проверка ПИД с прогнозом."""
import csv
import numpy as np
import thermal_model as m
def trial(cls=m.Simulation, cold=False, **kw):
    s=cls(m.Settings(**kw))
    for minute in range(150):
        if cold and minute==30:
            s.weather_offset=-5
        s.step()
    return np.array(s.history)

def metrics(rows):
    t,y,_,_,p=rows.T
    outside=np.flatnonzero(abs(y-22)>.3)
    start=outside[-1]+1 if len(outside) else 0
    # Сумма всех снижений температуры после минимума первых 10 минут.
    drop=np.maximum(0,-np.diff(y[y[:11].argmin():])).sum()
    return [start if start<=150 else None,max(0.,max(y)-22),drop,y[90],p.sum()/60000,abs(np.diff(p)).sum()]

if __name__=='__main__':
    tests=[('Базовый',m.Simulation,{}),
           ('Похолодание',m.Simulation,dict(cold=True)),('Мороз',m.Simulation,dict(outdoor=-10)),
           ('Малая',m.Simulation,dict(room=(3,2.5,2.4))),('Большая',m.Simulation,dict(room=(7,5,2.6))),
           ('Ближе',m.Simulation,dict(radiator_xy=(.8,.5))),('Шум',m.Simulation,dict(noise=.2)),
           ('Лимит',m.Simulation,dict(max_power=450))]
    with open('performance.csv','w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['Режим','Время, мин','Перегрев, К','Спады, К','90 мин, °C','кВт·ч','Изменения мощности, Вт'])
        for name,cls,opt in tests:
            a=trial(cls,**opt)
            assert np.isfinite(a).all() and np.all((a[:,4]>=0)&(a[:,4]<=opt.get('max_power',1500)))
            writer.writerow([name,*metrics(a)])
            print(name, *[round(float(x),4) if x is not None else '-' for x in metrics(a)],flush=True)
            if name=='Базовый':
                base=a
                print(a[[1,5,10,11,12,13,16,17,18,20,25,30,90],:][:,[0,1,4]])
    m.EULER_STEP=.5
    print('Проверка шага, К',max(abs(base[:,1]-trial()[:,1])))
    m.EULER_STEP=1.
    r=m.Room(m.Settings())
    x=r.initial_state()
    for i in range(1,21):
        x=r.predict(x,60,1500)
        if i in (15,16,20):
            print('Полная мощность',i,float(r.zone@x))
    assert metrics(base)[0]<=18 and metrics(base)[1]<.001 and metrics(base)[2]<.001
    assert np.allclose(trial(minutes=10)[:,1],base[:,1])
    # Баланс энергии за одну секунду при ненулевом теплообмене.
    x=r.initial_state()
    x[-1]=40
    delta=r.predict(x,1,1000)-x
    assert abs(r.capacity@delta-(1000-r.loss.sum()*13))<1e-7
    assert abs(r.capacity[-1]*delta[-1]-(1000-r.radiator_heat(x)))<1e-7
    print('Проверки пройдены')
