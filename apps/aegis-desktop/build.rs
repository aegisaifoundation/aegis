fn main() {
    println!("cargo:rerun-if-changed=assets/aegis.ico");
    winresource::WindowsResource::new()
        .set_icon("assets/aegis.ico")
        .set("ProductName", "Aegis Desktop")
        .set("FileDescription", "Aegis Desktop")
        .compile()
        .unwrap();
}
