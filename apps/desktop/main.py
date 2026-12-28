import argparse
import sys
import re
import os
import subprocess
import threading
import select
import socket
import webbrowser
import http.server
import json
from pathlib import Path
from uuid import uuid4

# Constants
UI_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = Path(__file__).resolve().parents[2]
# Default port for AEGIS local dashboard web server
UI_PORT = 5001

TRAINER = REPO_ROOT / "packages/aegis-training-engine/python/training_service.py"
BASE_MODEL = "SmolLM2-135M-Instruct"


def session_models():
    models = Path(get_model_dir())
    return {
        "base": BASE_MODEL if (models / BASE_MODEL / "model.safetensors").is_file() else None,
        "gguf": sorted(f.name for f in models.glob("smol-*.gguf")
                       if re.fullmatch(r"smol-[a-f0-9]{12}\.gguf", f.name) and f.is_file())
    }


def get_model_dir():
    return os.path.join(os.path.dirname(os.path.dirname(UI_DIR)), "models")

# ==========================================================================
# GGUF MODEL MANAGER
# ==========================================================================
class GGUFModelManager:
    def __init__(self):
        self.llm = None
        self.model_path = os.path.join(get_model_dir(), "model.gguf")
        self.active_lora = None
        self.lora_attached = False
        self.lock = threading.Lock()
        self.inference_lock = threading.Lock()

    def load_model(self, lora_path=None):
        with self.lock:
            if not os.path.exists(self.model_path):
                print(f"[GGUF Manager] Error: Base GGUF model not found at {self.model_path}")
                raise FileNotFoundError(f"Base GGUF model not found at {self.model_path}")

            print(f"[GGUF Manager] Loading GGUF Model: {self.model_path} with LoRA: {lora_path}")
            
            # Free old model memory if any
            if self.llm:
                del self.llm
                self.llm = None
                
            try:
                from llama_cpp import Llama

                self.llm = Llama(
                    model_path=self.model_path,
                    lora_path=lora_path,
                    n_ctx=2048,
                    n_threads=8,
                    verbose=False
                )
                self.active_lora = lora_path
                self.lora_attached = lora_path is not None
                print("[GGUF Manager] Model loaded successfully.")
            except Exception as e:
                print(f"[GGUF Manager] Error loading model: {e}")
                raise e

    def get_llm(self):
        if not self.llm:
            self.load_model()
        return self.llm

    def configure_lora(self, action, lora_name=None):
        if action == "detach":
            if self.lora_attached:
                self.load_model(lora_path=None)
            return True
        elif action == "attach":
            if not lora_name:
                raise ValueError("lora_name is required to attach")
            
            lora_dir = get_model_dir()
            if lora_name not in self.list_available_loras():
                raise ValueError("Unknown LoRA adapter")
            full_lora_path = os.path.realpath(os.path.join(lora_dir, lora_name))
            if os.path.dirname(full_lora_path) != os.path.realpath(lora_dir):
                raise ValueError("Invalid LoRA path")
            if not os.path.exists(full_lora_path):
                raise FileNotFoundError(f"LoRA adapter file not found: {full_lora_path}")
            
            self.load_model(lora_path=full_lora_path)
            return True
        return False

    def list_available_loras(self):
        lora_dir = get_model_dir()
        loras = []
        if os.path.exists(lora_dir):
            for file in os.listdir(lora_dir):
                if file.endswith(".gguf") and file != "model.gguf" and not re.fullmatch(r"smol-[a-f0-9]{12}\.gguf", file):
                    loras.append(file)
        return loras

# Initialize the single GGUF model manager
gguf_manager = GGUFModelManager()

# ==========================================================================
# REQUEST HANDLER (Serving UI files & GGUF API)
# ==========================================================================
class DesktopPeers:
    """Own only discovery started by this dashboard. Use the CLI's authenticated control channel."""
    def __init__(self, workspace):
        self.child = None
        self.lock = threading.Lock()
        self.enabled = workspace / "lan" / "desktop-enabled"
        self.env = {**os.environ, "AEGIS_WORKSPACE_ROOT": str(workspace)}
        bundled = REPO_ROOT / "bundled/node.exe"
        self.cli = [str(bundled) if bundled.exists() else "node", str(REPO_ROOT / "apps/aegis-cli/dist/index.js")]
        self.flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

    def owned(self):
        return self.child is not None and self.child.poll() is None

    def start(self):
        with self.lock:
            if not self.owned():
                self.child = subprocess.Popen([*self.cli, "runtime", "find", "node"], env=self.env,
                    stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=self.flags)

    def close(self):
        with self.lock:
            if self.owned():
                self.child.stdin.close()
                try:
                    self.child.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    self.child.kill()
                    self.child.wait()

    def request(self, data):
        op = data.get("op")
        peer = data.get("id", "")
        if not isinstance(peer, str):
            raise ValueError("Invalid device")
        if op == "start":
            self.start()
            return {"message":"Starting discovery"}
        if op == "stop":
            self.enabled.unlink(missing_ok=True)
            self.close()
            return {"message":"Stopped dashboard discovery"}
        if op == "restore":
            if not self.owned():
                raise ValueError("Start discovery from this dashboard first")
            if data.get("enable") is True:
                self.enabled.parent.mkdir(parents=True, exist_ok=True)
                self.enabled.touch()
            else:
                self.enabled.unlink(missing_ok=True)
            return {"message":"Startup preference updated"}
        if op == "ask":
            if not isinstance(data.get("text"),str) or len(data["text"])>4300:
                raise ValueError("Invalid question")
            cmd = subprocess.run([*self.cli,"lan","ask"], env=self.env, capture_output=True,timeout=16,
                input=json.dumps({"text":data["text"],"session":data.get("session","desktop")}),
                encoding="utf8",errors="replace",creationflags=self.flags)
            if cmd.returncode:
                raise ValueError(cmd.stderr.strip()[:240] or "Device request failed")
            return json.loads(cmd.stdout)
        if op == "name":
            name = data.get("name")
            if not isinstance(name,str) or (name and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,39}", name)):
                raise ValueError("Use a simple device name")
            args = ["node","name",name or "--clear"]
        elif op == "inspect":
            args = ["lan", "inspect"]
        elif op in ("connect", "disconnect", "remember", "forget") and re.fullmatch(r"lan-[a-f0-9]{32}", peer):
            args = [op, peer] if op in ("connect","disconnect") else ["lan",op,peer]
        elif op in ("yes","no","cancel") and re.fullmatch(r"[a-f0-9-]{36}", peer):
            args = ["task","cancel",peer] if op == "cancel" else ["lan","answer",peer,op]
        elif op == "resources" and re.fullmatch(r"auto|lan-[a-f0-9]{32}", peer):
            session = data.get("session", "desktop")
            if not isinstance(session,str) or not re.fullmatch(r"[a-zA-Z0-9_.:][a-zA-Z0-9_.:-]{0,127}", session):
                raise ValueError("Invalid session")
            args = ["task","run",peer,"resources","--session",session]
        else:
            raise ValueError("Invalid device action")
        cmd = subprocess.run([*self.cli,*args], env=self.env, stdin=subprocess.DEVNULL, capture_output=True,
                             timeout=75 if op=="connect" else 12, encoding="utf8", errors="replace", creationflags=self.flags)
        if cmd.returncode:
            if op=="inspect" and "Start aegis runtime find node" in cmd.stderr:
                file = self.enabled.with_name("name.txt")
                return {"offline":True,"owned":self.owned(),"profile":{"hostname":socket.gethostname(),
                    "name":file.read_text(encoding="utf8") if file.is_file() else None}}
            raise ValueError(cmd.stderr.strip()[:240] or "Device action failed")
        if op == "name":
            return json.loads(cmd.stdout)
        if op == "inspect":
            return dict(json.loads(cmd.stdout),owned=self.owned(),restore=self.enabled.exists())
        return {"message":"Request sent" if op=="resources" else "Updated"}

    def maintain(self):
        if self.enabled.exists() and not self.owned():
            try:
                if self.request({"op":"inspect"}).get("offline"):
                    self.start()
            except (OSError, ValueError, subprocess.SubprocessError):
                pass


class UIRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=UI_DIR, **kwargs)

    # Disable request logging to keep console clean
    def log_message(self, format, *args):
        pass

    def allow_origin(self):
        origin = self.headers.get('Origin')
        if origin:
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Vary', 'Origin')

    def parse_request(self):
        if not super().parse_request():
            return False
        return self.command == 'POST' or self.accept_origin()

    def accept_origin(self):
        hosts = {f"{host}:{self.server.server_port}" for host in ("localhost", "127.0.0.1")}
        if self.headers.get("Host") not in hosts or self.headers.get("Origin") not in (
                None, *("http://" + host for host in hosts)):
            self.send_error(403)
            return False
        return True

    def do_OPTIONS(self):
        self.send_response(200)
        self.allow_origin()
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        if self.path == "/api/training/models":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(json.dumps(session_models()).encode())
            return
        # Intercept GGUF status
        if self.path == '/api/gguf/lora/status':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.allow_origin()
            self.end_headers()
            
            status_data = {
                "attached": gguf_manager.lora_attached,
                "active_lora": os.path.basename(gguf_manager.active_lora) if gguf_manager.active_lora else None,
                "available_loras": gguf_manager.list_available_loras()
            }
            self.wfile.write(json.dumps(status_data).encode())
            return
        
        # Fallback to static files
        super().do_GET()

    def client_disconnected(self, *_):
        try:
            readable, _, _ = select.select([self.connection], [], [], 0)
            return bool(readable) and not self.connection.recv(1, socket.MSG_PEEK)
        except OSError:
            return True

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2 * 1024 * 1024:
                self.send_error(413 if size > 0 else 400)
                return
            # Drain the bounded request before closing a rejected POST on Windows.
            self.connection.settimeout(15)
            raw = self.rfile.read(size)
            self.connection.settimeout(None)
            if not self.accept_origin():
                return
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError()
        except TimeoutError:
            self.send_error(408)
            return
        except (ValueError, RecursionError):
            self.send_error(400)
            return
        if self.path == "/api/lan":
            if self.headers.get("X-Aegis-LAN") != "1" or not self.headers.get("Origin"):
                self.send_error(403)
                return
            try:
                result = self.server.peers.request(data)
            except (ValueError, OSError, subprocess.SubprocessError) as error:
                result = {"error": str(error)[:240]}
            self.send_response(200)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(json.dumps(result).encode())
            return
        # Native inference and adapter changes must not share a model concurrently.
        if not gguf_manager.inference_lock.acquire(blocking=False):
            self.send_error(409, "Model busy")
            return
        try:
            self.handle_model_request(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        finally:
            gguf_manager.inference_lock.release()

    def handle_session_model(self, data):
        if self.headers.get("X-Aegis-Training") != "1":
            self.send_error(403)
            return
        available = session_models()
        model = data.get("modelId")
        chat = self.path.endswith("/chat")
        if not model or model not in [available["base"], *available["gguf"]]:
            self.send_error(400, "Unknown model")
            return
        if chat:
            payload = data.get("prompt")
            if not isinstance(payload, str) or not 0 < len(payload.strip()) <= 1024:
                self.send_error(400, "Expected a short prompt")
                return
            args = ["chat", "--model", model]
        else:
            if model != BASE_MODEL or not isinstance(data.get("file"), dict) or "sessionId" in data:
                self.send_error(400, "Select one session export")
                return
            payload = json.dumps(data["file"], ensure_ascii=False)
            args = ["train", "--file", "-"]
            for key, flag in (("epochs", "epochs"), ("learningRate", "lr"), ("batchSize", "batch"),
                              ("rank", "rank"), ("alpha", "alpha"), ("validationThreshold", "threshold")):
                if key in data:
                    if type(data[key]) not in (int, float):
                        self.send_error(400, "Invalid training settings")
                        return
                    args.extend(["--" + flag, str(data[key])])

        self.send_response(200)
        self.send_header("Content-Type", "application/json" if chat else "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with subprocess.Popen([sys.executable, "-X", "utf8", "-B", "-u", str(TRAINER), *args],
                              env={**os.environ, "AEGIS_WORKSPACE_ROOT": str(self.server.workspace)},
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as child:
            with child.stdin:
                child.stdin.write(payload.encode("utf8"))
            for line in child.stdout:
                self.wfile.write(line if chat else b"data: " + line + b"\n")
                self.wfile.flush()

    def handle_model_request(self, data):
        if self.path in ("/api/training/train", "/api/training/chat"):
            return self.handle_session_model(data)
        # Intercept GGUF chat completion stream
        if self.path == '/api/gguf/chat':
            messages = data.get('messages', [])
            if not isinstance(messages, list) or not messages or not all(
                    isinstance(m, dict) and isinstance(m.get("content"), str) for m in messages):
                self.send_error(400)
                return

            temperature = data.get("temperature", 0.3)
            max_tokens = data.get("maxTokens", 250)
            if (type(temperature) not in (int, float) or not 0 <= temperature <= 1
                    or type(max_tokens) is not int or not 1 <= max_tokens <= 32768):
                self.send_error(400, "Invalid generation settings")
                return
            try:
                llm = gguf_manager.get_llm()
            except Exception as e:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.allow_origin()
                self.end_headers()
                self.wfile.write(json.dumps({"error": f"Failed to load GGUF model: {str(e)}"}).encode())
                return

            self.send_response(200)
            self.send_header('Content-Type', 'text/plain')
            self.allow_origin()
            self.end_headers()

            try:
                mapped = []
                for m in messages:
                    role = m.get('role', 'user')
                    if role not in ['system', 'user', 'assistant']:
                        role = 'user'
                    mapped.append({
                        "role": role,
                        "content": m.get('content', '')
                    })

                # Retain whole recent turns and reserve room for the reply.
                budget = llm.n_ctx() - 64
                costs = [len(llm.tokenize(m["content"].encode())) + 12 for m in mapped]
                while len(mapped) >= 3 and mapped[0]["role"] == "user" and sum(costs) > budget - 128:
                    del mapped[:2]
                    del costs[:2]
                if self.client_disconnected():
                    return
                response = llm.create_chat_completion(
                    messages=mapped,
                    stream=True,
                    temperature=temperature,
                    max_tokens=min(max_tokens, max(1, budget - sum(costs))),
                    stopping_criteria=self.client_disconnected
                )

                for chunk in response:
                    choices = chunk.get('choices', [])
                    if choices:
                        delta = choices[0].get('delta', {})
                        content = delta.get('content', '')
                        if content:
                            self.wfile.write(content.encode('utf-8'))
                            self.wfile.flush()
            except Exception as e:
                if self.client_disconnected():
                    return
                print("[GGUF Manager] Error during streaming:", type(e).__name__)
                self.wfile.write(f"\n[Streaming Error: {str(e)}]".encode())
            return

        # Intercept LoRA configuration updates
        if self.path == '/api/gguf/lora/config':
            action = data.get('action')
            if action not in ('attach', 'detach'):
                self.send_error(400)
                return
            lora_path = data.get('path')

            try:
                gguf_manager.configure_lora(action, lora_path)
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.allow_origin()
                self.end_headers()
                self.wfile.write(json.dumps({"success": True}).encode())
            except Exception as e:
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.allow_origin()
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode())
            return

        self.send_response(404)
        self.end_headers()

def start_ui_server(port, state_path=None, open_browser=False):
    with http.server.ThreadingHTTPServer(('127.0.0.1', port), UIRequestHandler) as server:
        server.workspace = state_path.parent.parent if state_path else REPO_ROOT / "workspace"
        server.peers = DesktopPeers(server.workspace)
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"[Agent] Dashboard available at {url}", flush=True)
        if state_path is None:
            try:
                server.serve_forever()
            finally:
                server.peers.close()
            return

        state_path.parent.mkdir(parents=True, exist_ok=True)
        instance = uuid4().hex
        stop_path = state_path.with_suffix(f".{instance}.stop")
        temporary = state_path.with_suffix(f".{instance}.tmp")
        temporary.write_text(json.dumps({"pid": os.getpid(), "instance": instance, "url": url}), encoding="utf-8")
        temporary.replace(state_path)
        try:
            if open_browser:
                webbrowser.open(url)
            server.timeout = 0.25
            server.peers.maintain()
            while not stop_path.exists():
                server.handle_request()
        finally:
            server.peers.close()
            server.server_close()
            try:
                state = json.loads(state_path.read_text(encoding="utf-8"))
                if state.get("instance") == instance:
                    state_path.unlink(missing_ok=True)
            except FileNotFoundError:
                pass
            stop_path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description="Run the AEGIS desktop Agent")
    parser.add_argument("--workspace", type=Path, default=Path(os.environ.get("AEGIS_WORKSPACE_ROOT", REPO_ROOT / "workspace")))
    parser.add_argument("--port", type=int, default=int(os.environ.get("AEGIS_DESKTOP_PORT", UI_PORT)))
    parser.add_argument("--no-browser", action="store_true", help="Serve the dashboard without opening a browser tab")
    parser.add_argument("--runtime-managed", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    workspace = args.workspace.resolve()

    if not args.runtime_managed:
        cli = REPO_ROOT / "apps" / "aegis-cli" / "dist" / "index.js"
        subprocess.run(
            ["node", str(cli), "agent", "start", "--engine-only"],
            cwd=REPO_ROOT,
            env={**os.environ, "AEGIS_WORKSPACE_ROOT": str(workspace)},
            check=True,
        )

    try:
        start_ui_server(args.port, workspace / "runtime" / "desktop-agent.json", not args.no_browser)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
