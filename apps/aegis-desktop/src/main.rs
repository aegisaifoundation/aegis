#![windows_subsystem = "windows"]
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Child, Command, Stdio},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::{Icon, WindowBuilder},
};
use wry::{WebContext, WebViewBuilder};

enum Msg {
    Input(Value),
    Reply(Value),
    Network(Value),
    Chunk(Value),
}

fn load_preferences(file: &std::path::Path) -> Option<Value> {
    fs::read(file)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(Value::is_object)
}
fn save_preferences(file: &std::path::Path, value: &Value) -> std::io::Result<()> {
    if !value.is_object() {
        return Err(std::io::Error::other("Invalid preferences"));
    }
    if let Some(previous) = load_preferences(file) {
        fs::write(file.with_extension("bak"), previous.to_string())?;
    }
    let temp = file.with_extension("tmp");
    fs::write(&temp, value.to_string())?;
    fs::rename(temp, file)
}
fn start_bridge(input: &Value) -> Option<Child> {
    let code = concat!(
        include_str!("../vendor/CoreClient.mjs"),
        "\n",
        include_str!("operator.mjs"),
        "\n",
        include_str!("commands.mjs"),
        "\n",
        include_str!("startup.mjs"),
        "\n",
        include_str!("bridge.mjs")
    );
    let root = env::current_exe().ok()?.parent()?.to_owned();
    let bundled = root.join("bundled/node.exe");
    let node = if bundled.is_file() {
        bundled
    } else {
        PathBuf::from(env::var_os("ProgramFiles")?).join("nodejs/node.exe")
    };
    let mut child = Command::new(node)
        .args(["--input-type=module", "-e", code])
        .env_remove("NODE_OPTIONS")
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    child
        .stdin
        .take()?
        .write_all(input.to_string().as_bytes())
        .ok()?;
    Some(child)
}
fn bridge(input: &Value) -> Option<Value> {
    serde_json::from_slice(&start_bridge(input)?.wait_with_output().ok()?.stdout).ok()
}
fn read_chat(reader: impl BufRead, mut emit: impl FnMut(Value)) -> Option<Value> {
    for line in reader.lines() {
        let data: Value = serde_json::from_str(&line.ok()?).ok()?;
        if data["delta"].is_string() {
            emit(data);
        } else {
            return Some(data);
        }
    }
    None
}
fn terminal(discovery: bool) -> std::io::Result<()> {
    let root = env::current_exe()?.parent().unwrap().to_path_buf();
    let bin = root.join("bin");
    if !bin.join("aegis.cmd").is_file() {
        return Err(std::io::ErrorKind::NotFound.into());
    }
    let system = PathBuf::from(env::var_os("SystemRoot").unwrap()).join("System32/cmd.exe");
    let mut cmd = Command::new(system);
    cmd.current_dir(&bin)
        .args(["/d", "/k"])
        .creation_flags(0x10);
    let mut paths = vec![bin, root.join("bundled")];
    paths.extend(env::split_paths(&env::var_os("PATH").unwrap_or_default()));
    if let Ok(path) = env::join_paths(paths) {
        cmd.env("PATH", path);
    }
    if env::var_os("AEGIS_PYTHON").is_none() {
        cmd.env("AEGIS_PYTHON", root.join("bundled/python/python.exe"));
    }
    if discovery {
        cmd.args(["aegis.cmd", "runtime", "find", "node"]);
    }
    cmd.spawn()?;
    Ok(())
}
fn dashboard() {
    // The legacy dashboard runs in a separate window with no desktop IPC handler.
    let events = tao::event_loop::EventLoop::new();
    let window = WindowBuilder::new()
        .with_title("Aegis · Core dashboard")
        .with_inner_size(LogicalSize::new(1260., 840.))
        .build(&events)
        .unwrap();
    let mut ctx = WebContext::new(Some(
        PathBuf::from(env::var_os("LOCALAPPDATA").unwrap()).join("AegisDesktop/Dashboard"),
    ));
    let view = WebViewBuilder::new_with_web_context(&mut ctx)
        .with_url("http://127.0.0.1:5001/")
        .with_navigation_handler(|url| url.starts_with("http://127.0.0.1:5001/"))
        .build(&window)
        .unwrap();
    events.run(move |event, _, control| {
        let _keep = (&window, &view);
        *control = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *control = ControlFlow::Exit
        }
    });
}
fn main() {
    if env::args().any(|s| s == "--dashboard") {
        dashboard();
        return;
    }
    let test = env::args().any(|s| s == "--self-test");
    let dir = if test {
        env::temp_dir().join(format!("aegis-ui-{}", std::process::id()))
    } else {
        PathBuf::from(env::var_os("LOCALAPPDATA").unwrap()).join("AegisDesktop")
    };
    fs::create_dir_all(&dir).unwrap();
    let prefs = dir.join("preferences.json");
    let settings = load_preferences(&prefs)
        .or_else(|| load_preferences(&prefs.with_extension("bak")))
        .unwrap_or(json!({}));
    let init =
        json!({"prefs":settings,"name":env::var("USERNAME").unwrap_or_default(),"test":test});
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let ipc = proxy.clone();
    let window = WindowBuilder::new()
        .with_title("Aegis Desktop")
        .with_visible(!test)
        .with_inner_size(LogicalSize::new(1180., 780.))
        .with_min_inner_size(LogicalSize::new(760., 540.))
        .with_window_icon(Some(
            Icon::from_rgba(include_bytes!("../assets/icon.rgba").to_vec(), 64, 64).unwrap(),
        ))
        .build(&event_loop)
        .unwrap();
    let mut context = WebContext::new(Some(dir.join("WebView")));
    let html = include_str!("../ui/index.html").replace(
        "/*APP*/",
        concat!(
            include_str!("../ui/desktop.js"),
            "\n",
            include_str!("../ui/operator.js"),
            "\n",
            include_str!("../ui/console.js"),
            "\n",
            include_str!("../ui/native.js")
        ),
    );
    let first = std::cell::Cell::new(true);
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_initialization_script(&format!("window.boot={init};if(boot.test)window.onerror=(message,url,line)=>window.ipc.postMessage(JSON.stringify({{op:'error',message,line}}));"))
        .with_navigation_handler(move |_| first.replace(false))
        .with_ipc_handler(move |request| {
            if request.body().len() < 16384 {
                if let Ok(data) = serde_json::from_str(request.body()) {
                    let _ = ipc.send_event(Msg::Input(data));
                }
            }
        })
        .with_html(html)
        .build(&window)
        .unwrap();
    if test {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(20));
            std::process::exit(3)
        });
    }
    let mut busy = false;
    let mut network_busy = false;
    let mut chat_child: Option<Child> = None;
    let mut stopped = false;
    event_loop.run(move |event, _, control| {
        *control = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if let Some(child) = chat_child.as_mut() {
                    let _ = child.kill();
                }
                *control = ControlFlow::Exit
            }
            Event::UserEvent(Msg::Input(v)) => match v["op"].as_str() {
                Some("error") if test => {
                    let _ = fs::write(dir.join("failure.json"), v.to_string());
                    std::process::exit(2)
                }
                Some("pass") if test => std::process::exit(0),
                Some("terminal") if !test => {
                    if terminal(v["discovery"] == true).is_err() {
                        let _ = view.evaluate_script(
                            "toast('Use the installed Desktop setup for a Core terminal')",
                        );
                    }
                }
                Some("save") if !test => {
                    if save_preferences(&prefs, &v["prefs"]).is_err() {
                        let _ = view.evaluate_script("toast('Could not save preferences')");
                    }
                }
                Some("network") if !test && !network_busy => {
                    network_busy = true;
                    let sink = proxy.clone();
                    std::thread::spawn(move || {
                        let result =
                            bridge(&v).unwrap_or(json!({"error":"Network bridge unavailable"}));
                        let _ = sink.send_event(Msg::Network(result));
                    });
                }
                Some("stopChat") if !test => {
                    if let Some(child) = chat_child.as_mut() {
                        stopped = child.kill().is_ok();
                    }
                }
                Some("chat") if !test && !busy => {
                    let mut input = v.clone();
                    input["stream"] = json!(true);
                    stopped = false;
                    if let Some(mut child) = start_bridge(&input) {
                        busy = true;
                        let stream = child.stdout.take().expect("piped chat");
                        chat_child = Some(child);
                        let sink = proxy.clone();
                        std::thread::spawn(move || {
                            let reply = read_chat(BufReader::new(stream), |delta| {
                                let _ = sink.send_event(Msg::Chunk(delta));
                            })
                            .unwrap_or(
                                json!({"answer":"The response was interrupted. Try again."}),
                            );
                            let _ = sink.send_event(Msg::Reply(reply));
                        });
                    } else {
                        let _ = view.evaluate_script(
                            "receive({answer:'Could not start the Desktop chat bridge.'})",
                        );
                    }
                }
                Some("status" | "operate" | "cli" | "dashboard") if !test && !busy => {
                    busy = true;
                    let sink = proxy.clone();
                    std::thread::spawn(move || {
                        let data =
                            bridge(&v).unwrap_or(json!({"offline":"Node bridge unavailable"}));
                        let _ = sink.send_event(Msg::Reply(data));
                    });
                }
                _ => {}
            },
            Event::UserEvent(Msg::Network(data)) => {
                network_busy = false;
                let _ = view.evaluate_script(&format!("networkReply({data})"));
            }
            Event::UserEvent(Msg::Chunk(data)) if !stopped => {
                let _ = view.evaluate_script(&format!("receiveChunk({data})"));
            }
            Event::UserEvent(Msg::Reply(mut data)) => {
                if let Some(mut child) = chat_child.take() {
                    std::thread::spawn(move || {
                        let _ = child.wait();
                    });
                    if stopped {
                        data = json!({"stopped":true});
                    }
                }
                busy = false;
                let _ = view.evaluate_script(&format!("receive({data})"));
            }
            _ => {}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preferences_backup_survives_invalid_json() {
        let file = env::temp_dir().join(format!("aegis-pref-{}.json", std::process::id()));
        let first = json!({"efficient":true});
        save_preferences(&file, &first).unwrap();
        save_preferences(&file, &json!({"efficient":false})).unwrap();
        fs::write(&file, "{").unwrap();
        assert_eq!(
            load_preferences(&file).or_else(|| load_preferences(&file.with_extension("bak"))),
            Some(first)
        );
        fs::remove_file(&file).unwrap();
        fs::remove_file(file.with_extension("bak")).unwrap();
    }
    #[test]
    fn streaming_frames() {
        let mut text = String::new();
        let reply = read_chat(
            &b"{\"delta\":\"hi\"}\n{\"delta\":\"!\"}\n{\"answer\":\"hi!\"}\n"[..],
            |v| text.push_str(v["delta"].as_str().unwrap()),
        )
        .unwrap();
        assert_eq!(text, "hi!");
        assert_eq!(reply["answer"], text);
        assert!(read_chat(&b"invalid\n"[..], |_| {}).is_none());
    }
    use std::{
        io::{BufRead, BufReader},
        net::TcpListener,
    };
    #[test]
    fn bundled_sdk_against_local_fixture() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        env::set_var(
            "AEGIS_DESKTOP_PORT",
            server.local_addr().unwrap().port().to_string(),
        );
        env::remove_var("AEGIS_API_TOKEN");
        let fixture = std::thread::spawn(move || {
            for incoming in server.incoming().take(7) {
                let mut stream = incoming.unwrap();
                let line = BufReader::new(&stream).lines().next().unwrap().unwrap();
                let (mime, body) = if line.starts_with("POST /api/v1/chat ") {
                    ("text/event-stream","event: response_chunk\ndata: {\"chunk\":\"hello\"}\n\nevent: execution_completed\ndata: {}\n\n")
                } else {
                    (
                        "application/json",
                        r#"{"status":"HEALTHY","version":"fixture","models":["sample"]}"#,
                    )
                };
                write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
            }
        });
        let snapshot = bridge(&json!({"op":"status"})).unwrap();
        assert_eq!(snapshot["models"][0], "sample");
        assert!(snapshot["local"]["total"].as_u64().unwrap() > 0);
        assert_eq!(
            bridge(&json!({"op":"chat","text":"hello"})).unwrap()["answer"],
            "hello"
        );
        fixture.join().unwrap();
    }
}
