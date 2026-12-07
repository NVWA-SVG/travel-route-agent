const API_URL = 'http://127.0.0.1:8000/api/import-note';

const titleEl = document.getElementById('noteTitle');
const contentEl = document.getElementById('noteContent');
const commentsEl = document.getElementById('noteComments');
const statusEl = document.getElementById('status');
const btnExtract = document.getElementById('btnExtract');
const btnPush = document.getElementById('btnPush');

let currentUrl = '';

function setStatus(msg, kind = '') {
  statusEl.textContent = msg;
  statusEl.className = kind;
}

function scrapeVisiblePageText() {
  const clean = (txt) =>
    String(txt || '')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  const titleSelectors = [
    '#detail-title',
    '.note-content .title',
    'h1',
    'title',
  ];
  let title = '';
  for (const sel of titleSelectors) {
    const el = document.querySelector(sel);
    if (el && clean(el.textContent)) {
      title = clean(el.textContent);
      break;
    }
  }
  if (!title) title = document.title || '网页攻略剪藏';

  const bodySelectors = [
    '#detail-desc',
    '.note-content .desc',
    '.note-text',
    'article',
    'main',
  ];
  let content = '';
  for (const sel of bodySelectors) {
    const el = document.querySelector(sel);
    const text = el ? clean(el.innerText || el.textContent) : '';
    if (text.length >= 20) {
      content = text;
      break;
    }
  }
  if (!content) {
    content = clean(document.body?.innerText || '').slice(0, 3500);
  }

  const commentEls = Array.from(
    document.querySelectorAll('.comment-item .content, .comments-container .content, .comment-text')
  );
  const commentLines = [];
  const seen = new Set();
  for (const el of commentEls) {
    const t = clean(el.innerText || el.textContent);
    if (t && t.length >= 2 && !seen.has(t)) {
      seen.add(t);
      commentLines.push(`- ${t}`);
    }
    if (commentLines.length >= 20) break;
  }

  return {
    title: title.slice(0, 100),
    url: location.href,
    content: content.slice(0, 5000),
    comments: commentLines.join('\n').slice(0, 2500),
  };
}

async function extractFromActiveTab() {
  setStatus('正在读取当前标签页可见文本...');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      setStatus('未找到活动标签页', 'err');
      return;
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrapeVisiblePageText,
    });
    const payload = results?.[0]?.result;
    if (!payload) {
      setStatus('当前页面无可读取文本（或为浏览器内置页）', 'err');
      return;
    }
    currentUrl = payload.url || '';
    titleEl.value = payload.title || '';
    contentEl.value = payload.content || '';
    commentsEl.value = payload.comments || '';
    setStatus(
      `已读取正文 ${contentEl.value.length} 字${commentsEl.value ? '及评论区摘要' : ''}，可编辑后推送`,
    );
  } catch (err) {
    setStatus(`读取失败: ${err?.message || err}`, 'err');
  }
}

async function pushToAgent() {
  const content = contentEl.value.trim();
  if (!content) {
    setStatus('正文不能为空，请先读取或粘贴内容', 'err');
    return;
  }
  btnPush.disabled = true;
  setStatus('正在推送到本地后端...');
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: titleEl.value.trim() || '小红书剪藏笔记',
        url: currentUrl,
        content,
        comments: commentsEl.value.trim(),
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body?.detail || `HTTP ${res.status}`);
    }
    setStatus('推送成功！请在网页端「贴笔记 → Chrome 剪藏队列」点击填入。', 'ok');
  } catch (err) {
    setStatus(`推送失败（请确认后端 8000 端口已启动）: ${err?.message || err}`, 'err');
  } finally {
    btnPush.disabled = false;
  }
}

btnExtract.addEventListener('click', extractFromActiveTab);
btnPush.addEventListener('click', pushToAgent);
document.addEventListener('DOMContentLoaded', extractFromActiveTab);
