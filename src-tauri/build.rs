fn main() {
    // icons/ 变更必须让构建脚本重跑。
    // tauri-build 自身只声明 tauri.conf.json 与 capabilities 为 rerun-if-changed，
    // 因此仅替换 icons/*.ico 时构建脚本不会重新执行，Windows 资源（RT_GROUP_ICON）
    // 不会重编进 exe —— 表现为任务栏/资源管理器里 exe 图标仍是旧的。
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
