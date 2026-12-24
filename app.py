"""Локальное окно в браузере. Время движется только по командам страницы."""
from dataclasses import asdict
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import json
import sys
import webbrowser
from thermal_model import Simulation, Settings

sim = Simulation()
result = None


def update(req):
    global sim, result
    if 'reset' in req:
        sim = Simulation(Settings(**req['reset']))
        result = None
    if 'move' in req:
        sim.move(**{k: v for k,v in req['move'].items() if k in ('sensor_xyz','radiator_xy')})
    if req.get('step'):
        sim.step()
        if sim.time == sim.deadline:
            result = sim.history[-1][1] - sim.room.s.target
    r = sim.room
    return dict(s=asdict(r.s),time=sim.time/60,history=list(sim.history),
                in_band=sim.in_band,energy=sim.energy,
                temps=r.temperatures(sim.state).tolist(),heat=r.radiator_heat(sim.state),
                low=sim.low,high=sim.high,result=result)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args):
        super().__init__(*args,directory=str(Path(__file__).parent/'dist'))

    def log_request(self,*args):
        pass

    def do_POST(self):
        if self.path!='/api' or self.headers.get('Content-Type')!='application/json' or self.headers.get('Host')!=f'127.0.0.1:{self.server.server_port}':
            return self.send_error(403)
        try:
            data=update(json.loads(self.rfile.read(min(8192,int(self.headers['Content-Length'])))))
        except (ValueError,TypeError,KeyError) as err:
            data={'error':str(err)}
        raw=json.dumps(data).encode()
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


if __name__=='__main__':
    from http.server import ThreadingHTTPServer
    from threading import Lock
    lock=Lock()
    original=Handler.do_POST
    def serialized(self):
        with lock:
            original(self)
    Handler.do_POST=serialized
    import errno
    try:
        server = ThreadingHTTPServer(('127.0.0.1',8766),Handler)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE:
            raise
        server = ThreadingHTTPServer(('127.0.0.1',0),Handler)
    with server:
        url=f'http://127.0.0.1:{server.server_port}' 
        print(url,flush=True)
        if '--quiet' not in sys.argv:
            webbrowser.open(url)
        server.serve_forever()
