import http.client
from contextlib import ExitStack
import importlib.util
import json
from pathlib import Path
import threading

spec = importlib.util.spec_from_file_location('desktop', Path(__file__).resolve().parents[1] / 'apps/desktop/main.py')
desktop = importlib.util.module_from_spec(spec)
spec.loader.exec_module(desktop)

with desktop.http.server.ThreadingHTTPServer(('127.0.0.1', 0), desktop.UIRequestHandler) as server, ExitStack() as cleanup:
    thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': 0.02})
    thread.start()
    cleanup.callback(thread.join)
    cleanup.callback(server.shutdown)

    def post(body, origin=None, route='chat'):
        client = http.client.HTTPConnection(*server.server_address, timeout=5)
        headers = {'Origin': origin} if origin else {}
        client.request('POST', '/api/gguf/' + route, json.dumps(body), headers)
        response = client.getresponse()
        response.read()
        client.close()
        return response.status

    for _ in range(20):
        assert post({}, 'https://example.org') == 403
    assert post(None) == 400
    assert post({'messages': [1]}) == 400
    assert post({'action': 'attach', 'path': 'unknown/subdir'}, route='lora/config') == 400
    class Model:
        def n_ctx(self):
            return 2048

        def tokenize(self, text):
            return text

        def create_chat_completion(self, **options):
            self.options = options
            return [{"choices": [{"delta": {"content": "hello"}}]}]

    model = Model()
    desktop.gguf_manager.llm = model
    body = {"messages": [{"role": "user", "content": "hello"}]}
    assert post(body) == 200
    assert model.options["max_tokens"] == 250 and model.options["temperature"] == 0.3
    assert post(dict(body, temperature=0, maxTokens=512)) == 200
    assert model.options["temperature"] == 0 and model.options["max_tokens"] == 512
    assert post(dict(body, maxTokens=-1)) == 400
    with desktop.gguf_manager.inference_lock:
        assert post(body) == 409

