// 点击工具栏图标 → 打开网站前台
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: 'http://localhost:5173' });
});
