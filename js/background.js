// background.js - Enhanced with OAuth and GitHub API

let isSyncing = false;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'TRACK_COMMENT') {
    trackComment(message.data);
  } else if (message.action === 'TRACK_ACTIVITY') {
    upsertActivity(message.data).then(sendResponse);
    return true;
  } else if (message.action === 'UPDATE_ISSUE_STATUS') {
    updateIssueStatus(message.data);
  } else if (message.action === 'GET_COMMENTS') {
    getComments().then(sendResponse);
    return true;
  } else if (message.action === 'DELETE_COMMENT') {
    deleteComment(message.id).then(sendResponse);
    return true;
  } else if (message.action === 'CLEAR_CLOSED') {
    clearClosedIssues().then(sendResponse);
    return true;
  } else if (message.action === 'EXCHANGE_CODE') {
    exchangeOAuthCode(message.code, message.redirectUrl).then(sendResponse);
    return true;
  } else if (message.action === 'FETCH_HISTORY') {
    fetchUserCommentHistory().then(sendResponse);
    return true;
  } else if (message.action === 'SYNC_NOW') {
    syncLatestActivity().then(sendResponse);
    return true;
  } else if (message.action === 'LOGOUT') {
    logout().then(sendResponse);
    return true;
  }
});

async function syncLatestActivity() {
  const auth = await chrome.storage.local.get(['isAuthenticated', 'accessToken', 'githubUsername']);
  if (!auth.isAuthenticated || !auth.accessToken || !auth.githubUsername) {
    return { success: false, error: 'Not authenticated' };
  }
  if (isSyncing) {
    return { success: false, error: 'Sync already running' };
  }

  isSyncing = true;
  try {
    return await fetchLatestActivity(auth.githubUsername, auth.accessToken);
  } finally {
    isSyncing = false;
  }
}

async function exchangeOAuthCode(code, redirectUrl = chrome.identity.getRedirectURL()) {
  try {
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        client_id: 'Ov23liOvjTRXyvCm3G9N',
        client_secret: 'd977b49bfd025b182e8eaf06539bd4cc00028da1',
        code: code,
        redirect_uri: redirectUrl
      })
    });

    const tokenData = await tokenResponse.json();
    if (tokenData.access_token) {
      const userResponse = await fetch('https://api.github.com/user', {
        headers: { 'Authorization': `token ${tokenData.access_token}` }
      });
      const user = await userResponse.json();
      
      await chrome.storage.local.set({
        accessToken: tokenData.access_token,
        githubUsername: user.login,
        isAuthenticated: true
      });
      
      return { success: true, username: user.login };
    }
    return { success: false, error: 'No access token' };
  } catch (err) {
    console.error('OAuth exchange failed', err);
    return { success: false, error: err.message };
  }
}

async function fetchUserCommentHistory() {
  try {
    const result = await chrome.storage.local.get(['accessToken', 'githubUsername']);
    if (!result.accessToken || !result.githubUsername) {
      return { success: false, error: 'Not authenticated' };
    }

    const username = result.githubUsername;
    const token = result.accessToken;
    const [assignedItems, rawPullItems, openedItems, commentedItems] = await Promise.all([
      searchIssues(`assignee:${username}+is:issue+is:open`, token),
      searchIssues(`author:${username}+is:pr`, token),
      searchIssues(`author:${username}+is:issue`, token),
      searchCommentedIssues(username, token)
    ]);
    const pullItems = await enrichPullItems(rawPullItems, token);

    const assignedUrls = new Set(assignedItems.map(item => item.html_url));
    const activityItems = [
      ...assignedItems.map(item => buildIssueActivity(item, 'assigned')),
      ...pullItems.map(item => buildIssueActivity(item, 'pulls')),
      ...openedItems.map(item => buildIssueActivity(item, 'opened'))
    ];

    for (const item of commentedItems) {
      if (activityItems.length >= 800) break;
      if (assignedUrls.has(item.html_url)) continue;

      const comments = await fetchIssueComments(item.comments_url, token);
      comments
        .filter(comment => comment.user?.login === username)
        .forEach(comment => activityItems.push(buildCommentActivity(item, comment)));

      await new Promise(resolve => setTimeout(resolve, 250));
    }

    // Merge with local tracked
    const localResult = await chrome.storage.local.get('trackedComments');
    const localComments = (localResult.trackedComments || [])
      .map(normalizeStoredActivity)
      .filter(item => item.source === 'live');
    const merged = [...activityItems, ...localComments];

    const unique = uniqueActivityItems(merged);

    // Sort by date, newest first
    unique.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    
    // Keep top 800
    const finalComments = unique.slice(0, 800);
    await chrome.storage.local.set({ trackedComments: finalComments, lastHistoryFetch: Date.now() });

    return { success: true, count: finalComments.length };
  } catch (err) {
    console.error('History fetch failed', err);
    return { success: false, error: err.message };
  }
}

async function fetchLatestActivity(username, token) {
  try {
    const [assignedItems, rawPullItems, openedItems, commentedItems] = await Promise.all([
      searchIssues(`assignee:${username}+is:issue+is:open`, token, 30),
      searchIssues(`author:${username}+is:pr`, token, 30),
      searchIssues(`author:${username}+is:issue`, token, 30),
      searchCommentedIssues(username, token, 20)
    ]);
    const pullItems = await enrichPullItems(rawPullItems, token);

    const assignedUrls = new Set(assignedItems.map(item => item.html_url));
    const activityItems = [
      ...assignedItems.map(item => buildIssueActivity(item, 'assigned')),
      ...pullItems.map(item => buildIssueActivity(item, 'pulls')),
      ...openedItems.map(item => buildIssueActivity(item, 'opened'))
    ];

    for (const item of commentedItems.slice(0, 10)) {
      if (assignedUrls.has(item.html_url)) continue;

      const comments = await fetchIssueComments(item.comments_url, token, 100);
      comments
        .filter(comment => comment.user?.login === username)
        .forEach(comment => activityItems.push(buildCommentActivity(item, comment)));

      await new Promise(resolve => setTimeout(resolve, 150));
    }

    await mergeActivityItems(activityItems);
    await chrome.storage.local.set({ lastActivitySync: Date.now() });
    return { success: true, count: activityItems.length };
  } catch (err) {
    console.error('Latest activity sync failed', err);
    return { success: false, error: err.message };
  }
}

async function searchCommentedIssues(username, token, maxItems = 200) {
  const searches = [`commenter:${username}+is:issue`, `commenter:${username}+is:pr`];
  const byUrl = new Map();

  for (const query of searches) {
    const items = await searchIssues(query, token, maxItems);
    items.forEach(item => byUrl.set(item.html_url, item));
  }

  return Array.from(byUrl.values());
}

async function searchIssues(query, token, maxItems = 200) {
  const items = [];
  let page = 1;
  let hasMore = true;

  while (hasMore && items.length < maxItems) {
    const searchUrl = `https://api.github.com/search/issues?q=${query}&sort=updated&order=desc&per_page=100&page=${page}`;
    const response = await fetch(searchUrl, { headers: githubHeaders(token) });

    if (!response.ok) {
      if (response.status === 403) throw new Error('Rate limited. Try later.');
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    const pageItems = data.items || [];
    items.push(...pageItems);
    hasMore = pageItems.length === 100;
    page++;
    await new Promise(resolve => setTimeout(resolve, 300));
  }

  return items.slice(0, maxItems);
}

async function fetchIssueComments(commentsUrl, token, maxItems = 500) {
  if (!commentsUrl) return [];
  const comments = [];
  let page = 1;
  let hasMore = true;

  while (hasMore && comments.length < maxItems) {
    const response = await fetch(`${commentsUrl}?per_page=100&page=${page}`, {
      headers: githubHeaders(token)
    });

    if (!response.ok) {
      if (response.status === 403) throw new Error('Rate limited. Try later.');
      throw new Error(`API error: ${response.status}`);
    }

    const pageComments = await response.json();
    comments.push(...pageComments);
    hasMore = pageComments.length === 100;
    page++;
  }

  return comments.slice(0, maxItems);
}

async function enrichPullItems(items, token) {
  const enriched = [];

  for (const item of items) {
    if (!item.pull_request?.url) {
      enriched.push(item);
      continue;
    }

    try {
      const response = await fetch(item.pull_request.url, { headers: githubHeaders(token) });
      if (!response.ok) {
        enriched.push(item);
        continue;
      }

      const details = await response.json();
      enriched.push({
        ...item,
        draft: details.draft,
        state: details.state || item.state,
        pull_request: {
          ...item.pull_request,
          merged_at: details.merged_at,
          merged: details.merged
        },
        updated_at: details.updated_at || item.updated_at
      });
    } catch (err) {
      console.warn('Failed to enrich pull request status', err);
      enriched.push(item);
    }

    await new Promise(resolve => setTimeout(resolve, 100));
  }

  return enriched;
}

async function mergeActivityItems(activityItems) {
  const localResult = await chrome.storage.local.get('trackedComments');
  const localItems = (localResult.trackedComments || []).map(normalizeStoredActivity);
  const merged = [...activityItems, ...localItems];
  const unique = uniqueActivityItems(merged);

  unique.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  await chrome.storage.local.set({ trackedComments: unique.slice(0, 800) });
}

function uniqueActivityItems(items) {
  const seen = new Set();
  return items.filter(item => {
    const key = getActivityKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getActivityKey(item) {
  if (item.section === 'comments') {
    return item.id || `${item.section}:${item.url}:${item.preview}`;
  }
  return `${item.section}:${item.url || item.repoFullName + '#' + item.number}`;
}

function githubHeaders(token) {
  return {
    'Authorization': `token ${token}`,
    'Accept': 'application/vnd.github.v3+json'
  };
}

function buildIssueActivity(item, section) {
  const repoFullName = getRepoFullName(item);
  return {
    id: `${section}-${repoFullName}-${item.number}`,
    section,
    itemType: item.pull_request ? 'pull' : 'issues',
    repoFullName,
    number: item.number,
    title: item.title,
    preview: previewText(item.body),
    url: item.html_url,
    updatedAt: item.updated_at || item.created_at,
    status: getActivityStatus(item),
    kindLabel: getActivityLabel(section, item),
    source: 'history'
  };
}

function buildCommentActivity(item, comment) {
  return {
    id: `comments-${comment.id}`,
    section: 'comments',
    itemType: item.pull_request ? 'pull' : 'issues',
    repoFullName: getRepoFullName(item),
    number: item.number,
    title: item.title,
    preview: previewText(comment.body),
    url: comment.html_url || item.html_url,
    updatedAt: comment.updated_at || comment.created_at,
    status: getActivityStatus(item),
    kindLabel: item.pull_request ? `Comment on PR #${item.number}` : `Comment on issue #${item.number}`,
    source: 'history'
  };
}

function normalizeStoredActivity(item) {
  if (item.section) return item;

  return {
    id: item.id,
    section: 'comments',
    itemType: item.issueType || 'issues',
    repoFullName: item.repoFullName,
    number: item.issueNumber,
    title: item.issueTitle,
    preview: item.commentPreview,
    url: item.issueUrl,
    updatedAt: item.commentedAt,
    status: item.issueStatus || 'open',
    kindLabel: item.issueType === 'pull' ? `Comment on PR #${item.issueNumber}` : `Comment on issue #${item.issueNumber}`,
    source: item.source || 'live'
  };
}

function getActivityStatus(item) {
  if (item.draft) return 'draft';
  if (item.pull_request?.merged || item.pull_request?.merged_at) return 'merged';
  if (item.pull_request && item.state === 'closed') return 'rejected';
  return item.state || 'open';
}

function getActivityLabel(section, item) {
  if (section === 'assigned') return `Assigned #${item.number}`;
  if (section === 'pulls') return `PR #${item.number}`;
  if (section === 'opened') return `Opened issue #${item.number}`;
  return item.pull_request ? `PR #${item.number}` : `Issue #${item.number}`;
}

function getRepoFullName(item) {
  if (item.repository?.full_name) return item.repository.full_name;
  return item.repository_url?.split('/repos/')[1] || '';
}

function previewText(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  return cleaned.length > 120 ? `${cleaned.substring(0, 120)}...` : cleaned;
}

async function logout() {
  await chrome.storage.local.remove(['accessToken', 'githubUsername', 'isAuthenticated', 'trackedComments']);
  await chrome.identity.removeCachedAuthToken({ token: '' });
  return { success: true };
}

// Existing functions
async function trackComment(commentData) {
  try {
    const result = await chrome.storage.local.get('trackedComments');
    const comments = result.trackedComments || [];
    const commentActivity = normalizeStoredActivity({...commentData, source: 'live'});
    const isDuplicate = comments.some(c => {
      const activity = normalizeStoredActivity(c);
      return activity.url === commentActivity.url && activity.preview === commentActivity.preview;
    });

    if (!isDuplicate) {
      comments.unshift(commentActivity);
      if (comments.length > 800) comments.splice(800);
      await chrome.storage.local.set({ trackedComments: comments });
    }
  } catch (err) {
    console.error('Failed to save comment', err);
  }
}

async function upsertActivity(activityData) {
  try {
    const result = await chrome.storage.local.get('trackedComments');
    const incoming = normalizeStoredActivity(activityData);
    const comments = (result.trackedComments || []).map(normalizeStoredActivity);
    const withoutExisting = comments.filter(item =>
      item.id !== incoming.id &&
      !(item.url === incoming.url && item.section === incoming.section)
    );
    const merged = [incoming, ...withoutExisting]
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .slice(0, 800);

    await chrome.storage.local.set({ trackedComments: merged });
    return { success: true };
  } catch (err) {
    console.error('Failed to save activity', err);
    return { success: false, error: err.message };
  }
}

async function updateIssueStatus({ repoFullName, issueNumber, status }) {
  const result = await chrome.storage.local.get('trackedComments');
  const comments = result.trackedComments || [];
  let updated = false;

  comments.forEach(c => {
    const number = c.number || c.issueNumber;
    if (c.repoFullName === repoFullName && String(number) === String(issueNumber)) {
      c.status = status;
      c.issueStatus = status;
      updated = true;
    }
  });

  if (updated) {
    await chrome.storage.local.set({ trackedComments: comments });
  }
}

async function getComments() {
  const result = await chrome.storage.local.get('trackedComments');
  return result.trackedComments || [];
}

async function deleteComment(id) {
  const result = await chrome.storage.local.get('trackedComments');
  const comments = (result.trackedComments || []).filter(c => c.id !== id);
  await chrome.storage.local.set({ trackedComments: comments });
  return { success: true };
}

async function clearClosedIssues() {
  const result = await chrome.storage.local.get('trackedComments');
  const comments = (result.trackedComments || []).filter(c => {
    const status = c.status || c.issueStatus || 'open';
    return status === 'open' || status === 'draft';
  });
  await chrome.storage.local.set({ trackedComments: comments });
  return { cleared: true };
}
