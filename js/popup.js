// popup.js - Enhanced with OAuth + historical fetch

let allComments = [];
let currentFilter = 'open';
let currentSection = 'all';
let searchQuery = '';
let isAuthenticated = false;
let githubUsername = 'Rahul-Kumar-prog';

const commentList = document.getElementById('commentList');
const emptyState = document.getElementById('emptyState');
const totalCount = document.getElementById('totalCount');
const openCount = document.getElementById('openCount');
const closedCount = document.getElementById('closedCount');
const mergedCount = document.getElementById('mergedCount');
const storageInfo = document.getElementById('storageInfo');
const searchInput = document.getElementById('searchInput');
const statusFilter = document.getElementById('statusFilter');
const headerActions = document.getElementById('headerActions');
const authSection = document.getElementById('authSection');
const loadingSection = document.getElementById('loadingSection');
const mainContent = document.getElementById('mainContent');
const loadingTitle = document.getElementById('loadingTitle');
const loadingMessage = document.getElementById('loadingMessage');
const footer = document.getElementById('footer');
const mainContentSections = document.querySelectorAll('.filter-bar, .stats-bar, .comment-list');
const sectionTabs = document.querySelectorAll('.section-tab');
const githubClientId = 'Ov23liOvjTRXyvCm3G9N';
const reloadCooldownMs = 60000;
const reloadCooldownKey = 'reloadCooldownUntil';
const refreshButtonHtml = '<svg viewBox="0 0 16 16" fill="none"><path d="M13.5 2.5A7 7 0 1 1 8 1M13.5 2.5V6M13.5 2.5H10" stroke="currentColor" stroke-width="1.5"/></svg>';
let reloadCooldownTimer = null;

function timeAgo(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const diff = Math.floor((now - date) / 1000);

  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

async function checkAuthStatus() {
  const result = await chrome.storage.local.get(['isAuthenticated', 'githubUsername', 'accessToken']);
  isAuthenticated = result.isAuthenticated || false;
  if (isAuthenticated && result.githubUsername) githubUsername = result.githubUsername;
  return isAuthenticated;
}

function showAuthUI() {
  authSection.style.display = 'flex';
  loadingSection.style.display = 'none';
  mainContent.style.display = 'none';
  document.querySelector('.section-tabs').style.display = 'none';
  mainContentSections.forEach(el => el.style.display = 'none');
  footer.style.display = 'none';
  headerActions.innerHTML = '';
}

function showMainUI() {
  authSection.style.display = 'none';
  loadingSection.style.display = 'none';
  mainContent.style.display = 'block';
  document.querySelector('.filter-bar').style.display = 'flex';
  document.querySelector('.section-tabs').style.display = 'flex';
  document.querySelector('.stats-bar').style.display = 'flex';
  document.querySelector('.comment-list').style.display = 'block';
  footer.style.display = 'flex';
  headerActions.innerHTML = `
    <button class="btn-icon" id="fetchHistoryBtn" title="Fetch History">
      <svg viewBox="0 0 16 16" fill="none"><path d="M1 4h16v2H1zm0 6h16v2H1zm0-4.5L8 7.5l7 2.5v-5z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    </button>
    <button class="btn-icon" id="clearClosedBtn" title="Clear Closed">
      <svg viewBox="0 0 16 16" fill="none"><path d="M2 4h12M5 4V2h6v2M6 7v5M10 7v5M3 4l1 9h8l1-9" stroke="currentColor" stroke-width="1.5"/></svg>
    </button>
    <button class="btn-icon" id="refreshBtn" title="Sync latest activity">
      ${refreshButtonHtml}
    </button>
    <button class="btn-icon logout-btn" id="logoutBtn" title="Logout">
      <svg viewBox="0 0 16 16"><path d="M12 2L7 7l5 5M5 2v12" stroke="currentColor" stroke-width="1.5"/></svg>
    </button>
  `;
  updateReloadButton();
}

function showLoadingUI(title = 'Connecting GitHub', message = 'Checking your GitHub login...') {
  authSection.style.display = 'none';
  loadingSection.style.display = 'flex';
  mainContent.style.display = 'none';
  document.querySelector('.section-tabs').style.display = 'none';
  mainContentSections.forEach(el => el.style.display = 'none');
  footer.style.display = 'none';
  headerActions.innerHTML = '';
  loadingTitle.textContent = title;
  loadingMessage.textContent = message;
}

function getFilteredComments() {
  return allComments
    .map(normalizeActivity)
    .filter((item, index, self) =>
      index === self.findIndex(candidate =>
        getActivityKey(candidate) === getActivityKey(item)
      )
    )
    .filter(item => {
      const matchesSection = currentSection === 'all' || item.section === currentSection;
      const matchesStatus =
        currentFilter === 'all' ||
        (currentFilter === 'open' && item.status === 'open') ||
        (currentFilter === 'closed' && (item.status === 'closed' || item.status === 'rejected')) ||
        (currentFilter === 'merged' && item.status === 'merged') ||
        (currentFilter === 'rejected' && item.status === 'rejected') ||
        (currentFilter === 'draft' && item.status === 'draft');

      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.repo.toLowerCase().includes(q) ||
        item.preview.toLowerCase().includes(q) ||
        item.kindLabel.toLowerCase().includes(q);

      return matchesSection && matchesStatus && matchesSearch;
    })
    .sort((a, b) => getActivityTime(b) - getActivityTime(a));
}

function renderComments() {
  const filtered = getFilteredComments();
  const sectionItems = allComments.map(normalizeActivity).filter(item => currentSection === 'all' || item.section === currentSection);
  const openItems = sectionItems.filter(item => item.status === 'open').length;
  const closedItems = sectionItems.filter(item => item.status === 'closed' || item.status === 'rejected').length;
  const mergedItems = sectionItems.filter(item => item.status === 'merged').length;

  totalCount.textContent = sectionItems.length;
  openCount.textContent = openItems;
  closedCount.textContent = closedItems;
  mergedCount.textContent = mergedItems;

  const existing = commentList.querySelectorAll('.comment-card');
  existing.forEach(el => el.remove());

  if (filtered.length === 0) {
    emptyState.style.display = 'flex';
    emptyState.querySelector('p').textContent = 'No activity found.';
    emptyState.querySelector('span').textContent = 'Try another section, status, or fetch history again.';
    return;
  }

  emptyState.style.display = 'none';

  filtered.forEach(item => {
    const card = document.createElement('div');
    card.className = 'comment-card';
    card.innerHTML = `
      <div class="card-top">
        <span class="repo-label">${escapeHtml(item.repo)}</span>
        <div class="issue-badge">
          <span class="status-dot ${item.status}"></span>
          <span class="status-text ${item.status}">${item.status}</span>
        </div>
      </div>
      <div class="issue-title">${escapeHtml(item.title)}</div>
      <div class="comment-preview">${escapeHtml(item.preview)}</div>
      <div class="card-bottom">
        <span class="comment-time">${timeAgo(item.updatedAt)}</span>
        <span class="type-tag ${item.section}">${escapeHtml(item.kindLabel)}</span>
      </div>
      <button class="delete-btn" data-id="${item.id}" title="Remove">
        <svg viewBox="0 0 10 10" fill="none"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      </button>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.delete-btn')) return;
      chrome.tabs.create({ url: item.url });
    });

    card.querySelector('.delete-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      await chrome.runtime.sendMessage({ action: 'DELETE_COMMENT', id: item.id });
      setTimeout(loadComments, 200);
    });

    commentList.appendChild(card);
  });

  chrome.storage.local.getBytesInUse(null, (bytes) => {
    const kb = (bytes / 1024).toFixed(1);
    storageInfo.textContent = `${kb} KB used`;
  });
}

function normalizeActivity(item) {
  const section = item.section || (item.source === 'history' || item.source === 'live' ? 'comments' : 'opened');
  const issueType = item.itemType || item.issueType || 'issues';
  const number = item.number || item.issueNumber || '';
  const status = item.status || item.issueStatus || 'open';
  const title = item.title || item.issueTitle || (number ? `#${number}` : 'GitHub activity');
  const repo = item.repoFullName || item.repo || '';
  const preview = item.preview || item.commentPreview || '';
  const updatedAt = item.updatedAt || item.commentedAt || item.createdAt || new Date().toISOString();
  const id = item.id || `${section}-${repo}-${number}-${updatedAt}`;
  const url = item.url || item.issueUrl || item.htmlUrl || 'https://github.com';
  const kindLabel = item.kindLabel || getKindLabel(section, issueType, number);

  return { id, section, issueType, number, status, title, repo, preview, updatedAt, url, kindLabel };
}

function getActivityTime(item) {
  const time = new Date(item.updatedAt).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function getActivityKey(item) {
  if (item.section === 'comments') return item.id || `${item.section}:${item.url}:${item.preview}`;
  return `${item.section}:${item.url || item.repo + '#' + item.number}`;
}

function getKindLabel(section, issueType, number) {
  if (section === 'assigned') return number ? `Assigned #${number}` : 'Assigned';
  if (section === 'pulls') return number ? `PR #${number}` : 'Pull request';
  if (section === 'comments') return number ? `Comment #${number}` : 'Comment';
  if (section === 'opened') return number ? `Opened #${number}` : 'Opened issue';
  return issueType === 'pull' ? `PR #${number}` : `Issue #${number}`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = String(str || '');
  return div.innerHTML;
}

function showToast(msg, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => toast.remove(), 3000);
}

async function loadComments() {
  allComments = await chrome.runtime.sendMessage({ action: 'GET_COMMENTS' });
  renderComments();
}

async function fetchHistoryAndRender() {
  showLoadingUI('Fetching activity', 'Pulling your GitHub issues, PRs, assignments, and comments...');
  const result = await chrome.runtime.sendMessage({ action: 'FETCH_HISTORY' });
  if (!result.success) {
    showAuthUI();
    showToast(result.error || 'Could not fetch history', 'error');
    return;
  }

  showMainUI();
  await loadComments();
  showToast(`Fetched ${result.count} items`);
}

async function syncLatestAndRender() {
  const cooldownRemaining = await getReloadCooldownRemaining();
  if (cooldownRemaining > 0) {
    showToast(`Wait ${Math.ceil(cooldownRemaining / 1000)}s before syncing again`);
    return;
  }

  await startReloadCooldown();
  showToast('Syncing latest GitHub activity...');

  const result = await chrome.runtime.sendMessage({ action: 'SYNC_NOW' });
  if (!result?.success) {
    showToast(result?.error || 'Sync failed', 'error');
    await loadComments();
    return;
  }

  await loadComments();
  showToast(`Synced ${result.count || 0} latest items`);
}

async function getReloadCooldownRemaining() {
  const result = await chrome.storage.local.get(reloadCooldownKey);
  return Math.max(0, (result[reloadCooldownKey] || 0) - Date.now());
}

async function startReloadCooldown() {
  await chrome.storage.local.set({ [reloadCooldownKey]: Date.now() + reloadCooldownMs });
  updateReloadButton();
}

async function updateReloadButton() {
  const button = document.getElementById('refreshBtn');
  if (!button) return;

  clearInterval(reloadCooldownTimer);

  const render = async () => {
    const remaining = await getReloadCooldownRemaining();
    if (remaining <= 0) {
      clearInterval(reloadCooldownTimer);
      button.disabled = false;
      button.classList.remove('sync-cooldown');
      button.title = 'Sync latest activity';
      button.innerHTML = refreshButtonHtml;
      return;
    }

    button.disabled = true;
    button.classList.add('sync-cooldown');
    button.title = 'Sync cooldown';
    button.textContent = `${Math.ceil(remaining / 1000)}s`;
  };

  await render();
  reloadCooldownTimer = setInterval(render, 1000);
}

async function init() {
  const authenticated = await checkAuthStatus();
  if (authenticated) {
    showMainUI();
    await loadComments();
  } else {
    showAuthUI();
  }
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes.trackedComments || !isAuthenticated) return;
  allComments = changes.trackedComments.newValue || [];
  renderComments();
});

// Event listeners (dynamic)
document.addEventListener('click', async (e) => {
  if (e.target.closest('#githubLoginBtn')) {
    try {
      showLoadingUI('Connecting GitHub', 'Checking your GitHub login...');
      const redirectUrl = chrome.identity.getRedirectURL();
      const authUrl = new URL('https://github.com/login/oauth/authorize');
      authUrl.searchParams.set('client_id', githubClientId);
      authUrl.searchParams.set('scope', 'read:user repo');
      authUrl.searchParams.set('redirect_uri', redirectUrl);

      const responseUrl = await chrome.identity.launchWebAuthFlow({
        url: authUrl.toString(),
        interactive: true
      });
      
      // Parse token from callback
      const url = new URL(responseUrl);
      const token = url.searchParams.get('code');
      if (token) {
        // Send code to background for token exchange
        const result = await chrome.runtime.sendMessage({ action: 'EXCHANGE_CODE', code: token, redirectUrl });
        if (result.success) {
          isAuthenticated = true;
          await fetchHistoryAndRender();
        } else {
          showAuthUI();
          showToast(result.error || 'Login failed', 'error');
        }
      } else {
        showAuthUI();
        showToast('Login did not return an auth code', 'error');
      }
    } catch (err) {
      showAuthUI();
      showToast('Auth error: ' + err.message, 'error');
    }
  } else if (e.target.closest('#fetchHistoryBtn')) {
    await fetchHistoryAndRender();
  } else if (e.target.closest('#logoutBtn')) {
    await chrome.runtime.sendMessage({ action: 'LOGOUT' });
    isAuthenticated = false;
    showAuthUI();
    showToast('Logged out');
  } else if (e.target.closest('#clearClosedBtn')) {
    const result = await chrome.runtime.sendMessage({ action: 'CLEAR_CLOSED' });
    if (result.cleared) showToast('Cleared closed issues');
    loadComments();
  } else if (e.target.closest('#refreshBtn')) {
    await syncLatestAndRender();
  }
});

// Search/filter
document.addEventListener('input', (e) => {
  if (e.target.id === 'searchInput') {
    searchQuery = e.target.value.trim();
    renderComments();
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'statusFilter') {
    currentFilter = e.target.value;
    renderComments();
  }
});

document.addEventListener('click', (e) => {
  const tab = e.target.closest('.section-tab');
  if (!tab) return;

  currentSection = tab.dataset.section;
  currentFilter = 'open';
  statusFilter.value = 'open';
  sectionTabs.forEach(item => item.classList.toggle('active', item === tab));
  renderComments();
});

init();
