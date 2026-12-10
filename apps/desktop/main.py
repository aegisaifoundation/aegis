import argparse
import os
import subprocess
import threading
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
            full_lora_path = os.path.join(lora_dir, lora_name)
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
                if file.endswith(".gguf") and file != "model.gguf":
                    loras.append(file)
        return loras

# Initialize the single GGUF model manager
gguf_manager = GGUFModelManager()

# ==========================================================================
# REQUEST HANDLER (Serving UI files & GGUF API)
# ==========================================================================
class UIRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=UI_DIR, **kwargs)

    # Disable request logging to keep console clean
    def log_message(self, format, *args):
        pass

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        # Intercept GGUF status
        if self.path == '/api/gguf/lora/status':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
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

    def do_POST(self):
        # Intercept GGUF chat completion stream
        if self.path == '/api/gguf/chat':
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length).decode('utf-8')
            data = json.loads(post_data)
            messages = data.get('messages', [])
            print(f"[Python Server] Received messages: {json.dumps(messages, indent=2)}")

            try:
                llm = gguf_manager.get_llm()
            except Exception as e:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(json.dumps({"error": f"Failed to load GGUF model: {str(e)}"}).encode())
                return

            self.send_response(200)
            self.send_header('Content-Type', 'text/plain')
            self.send_header('Access-Control-Allow-Origin', '*')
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

                response = llm.create_chat_completion(
                    messages=mapped,
                    stream=True,
                    temperature=0.3,
                    max_tokens=250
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
                print(f"[GGUF Manager] Error during streaming: {e}")
                self.wfile.write(f"\n[Streaming Error: {str(e)}]".encode())
            return

        # Intercept LoRA configuration updates
        if self.path == '/api/gguf/lora/config':
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length).decode('utf-8')
            data = json.loads(post_data)
            action = data.get('action')
            lora_path = data.get('path')

            try:
                gguf_manager.configure_lora(action, lora_path)
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(json.dumps({"success": True}).encode())
            except Exception as e:
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode())
            return

        self.send_response(404)
        self.end_headers()

def start_ui_server(port, state_path=None, open_browser=False):
    with http.server.ThreadingHTTPServer(('127.0.0.1', port), UIRequestHandler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"[Agent] Dashboard available at {url}", flush=True)
        if state_path is None:
            server.serve_forever()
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
            while not stop_path.exists():
                server.handle_request()
        finally:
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
