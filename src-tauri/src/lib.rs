mod commands;
mod db;
mod export;
mod import;
mod ingest;
mod models;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_handle = app.handle();
            db::init(app_handle)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::paper::get_papers,
            commands::paper::get_paper,
            commands::paper::create_paper,
            commands::paper::update_paper,
            commands::paper::delete_paper,
            commands::relation::create_relation,
            commands::relation::delete_relation,
            commands::relation::list_relations,
            commands::relation::list_all_relations,
            commands::tag::list_tags,
            commands::tag::create_tag,
            commands::tag::update_tag,
            commands::tag::delete_tag,
            commands::term::list_terms,
            commands::term::list_term_categories,
            commands::term::create_term,
            commands::term::update_term,
            commands::term::delete_term,
            commands::term::match_terms,
            commands::term::link_term,
            commands::term::unlink_term,
            commands::term::list_term_papers,
            commands::term::term_is_linked,
            commands::term::export_terms,
            commands::term::save_term_export,
            commands::lens::list_lenses,
            commands::lens::create_lens,
            commands::lens::update_lens,
            commands::lens::delete_lens,
            commands::window::get_window_controls_hint,
            commands::storage::get_storage_info,
            commands::storage::get_storage_warning,
            commands::storage::check_data_dir,
            commands::storage::set_data_dir,
            commands::storage::open_data_dir,
            commands::export::export_papers,
            commands::import::import_bibtex,
            commands::import::load_example_bibtex,
            commands::zotero::zotero_list_collections,
            commands::ingest::ingest_list_sources,
            commands::ingest::ingest_save_source,
            commands::ingest::ingest_remove_source,
            commands::ingest::ingest_pull,
            commands::ingest::ingest_commit,
            commands::ingest::ingest_auto_pull,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
