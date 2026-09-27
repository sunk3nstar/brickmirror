use std::time::Duration;

use serde::Deserialize;

use crate::models::ingest::{parse_envelope, ParsedEnvelope, RawIngestEnvelope};

/// 客户端实现的协议版本
pub const PROTOCOL_VERSION: i32 = 1;

/// 单页请求条数上限（服务端可自行再降）
const PAGE_LIMIT: usize = 200;
/// 安全阀：防止服务端游标不前进导致死循环
const MAX_PAGES: usize = 100;

#[derive(Debug, Deserialize)]
struct MetaResponse {
    #[serde(default)]
    protocol_version: Option<i32>,
    #[serde(default)]
    provider: Option<String>,
}

/// 按游标分页拉取全部新条目（先 `GET /v1/meta` 协商，再 `GET /v1/items?after=&limit=`），
/// 合并为一个解析结果。游标为整数序列号（字符串形式），`after` 为 None 时从头开始。
pub async fn fetch_all(
    base_url: &str,
    token: Option<&str>,
    after: Option<&str>,
) -> Result<ParsedEnvelope, String> {
    let base = base_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("源配置缺少 base_url".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败：{}", e))?;

    // 连通性 + 协议版本协商；信封自身的 provider 优先于 meta 的
    let meta_provider = fetch_meta(&client, base, token).await?;
    let mut provider = meta_provider.filter(|p| !p.trim().is_empty());

    let mut cursor = after
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("0")
        .to_string();

    let mut merged = ParsedEnvelope::default();

    for _ in 0..MAX_PAGES {
        let url = format!("{}/v1/items?after={}&limit={}", base, cursor, PAGE_LIMIT);

        let mut request = client.get(&url);
        if let Some(token) = token.map(str::trim).filter(|t| !t.is_empty()) {
            request = request.bearer_auth(token);
        }

        let response = request
            .send()
            .await
            .map_err(|e| format!("请求 {} 失败：{}", url, e))?;

        let status = response.status();
        if !status.is_success() {
            return Err(format!("源返回 HTTP {}（{}）", status.as_u16(), url));
        }

        let raw: RawIngestEnvelope = response
            .json()
            .await
            .map_err(|e| format!("解析响应失败：{}", e))?;

        let page = parse_envelope(raw);
        if let Some(page_provider) = page.provider.clone().filter(|p| !p.trim().is_empty()) {
            provider = Some(page_provider);
        }
        let page_empty = page.items.is_empty();
        merged.items.extend(page.items);
        merged.rejected.extend(page.rejected);

        let next = page.next_cursor.unwrap_or_default().trim().to_string();
        // 服务端未给出游标或游标未前进：本页即为最后一页
        if next.is_empty() || next == cursor {
            merged.next_cursor = Some(cursor);
            merged.provider = provider;
            return Ok(merged);
        }
        cursor = next;
        if page_empty {
            merged.next_cursor = Some(cursor);
            merged.provider = provider;
            return Ok(merged);
        }
    }

    // 触发安全阀：以当前游标为准，避免重复消费
    merged.next_cursor = Some(cursor);
    merged.provider = provider;
    Ok(merged)
}

async fn fetch_meta(
    client: &reqwest::Client,
    base: &str,
    token: Option<&str>,
) -> Result<Option<String>, String> {
    let url = format!("{}/v1/meta", base);
    let mut request = client.get(&url);
    if let Some(token) = token.map(str::trim).filter(|t| !t.is_empty()) {
        request = request.bearer_auth(token);
    }

    let response = request
        .send()
        .await
        .map_err(|e| format!("连接 {} 失败：{}", url, e))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "源元信息接口返回 HTTP {}（{}）",
            status.as_u16(),
            url
        ));
    }

    let meta: MetaResponse = response
        .json()
        .await
        .map_err(|e| format!("解析 {} 响应失败：{}", url, e))?;

    if let Some(version) = meta.protocol_version {
        if version != PROTOCOL_VERSION {
            return Err(format!(
                "协议版本不兼容：源实现 v{}，客户端支持 v{}",
                version, PROTOCOL_VERSION
            ));
        }
    }

    Ok(meta.provider)
}
