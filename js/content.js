// content.js - Runs on GitHub pages to detect visible activity immediately.

(function () {
  'use strict';

  const isIssuePage = () => /github\.com\/[^/]+\/[^/]+\/(issues|pull)\/\d+/.test(location.href);
  let lastReportedSignature = '';
  let mutationTimer = null;

  function getIssueInfo() {
    const pathParts = location.pathname.split('/');
    const owner = pathParts[1];
    const repo = pathParts[2];
    const type = pathParts[3]; // 'issues' or 'pull'
    const number = pathParts[4];

    const titleEl = document.querySelector('.js-issue-title, [data-testid="issue-title"], h1 bdi');
    const title = titleEl ? titleEl.innerText.trim() : document.title.replace(' · GitHub', '');

    const status = getIssueStatus(type);

    return { owner, repo, type, number, title, status, url: location.href.split('#')[0] };
  }

  function getIssueStatus(type) {
    const statusEls = Array.from(document.querySelectorAll(
      '.State, [data-component="StateLabel"], [data-testid="issue-state"], [data-testid="header-state"]'
    ));
    const text = statusEls
      .map(el => `${el.innerText || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`)
      .join(' ')
      .toLowerCase();
    const pageText = document.body.innerText.toLowerCase();

    if (text.includes('merged') || pageText.includes('pull request successfully merged and closed')) return 'merged';
    if (text.includes('draft')) return 'draft';
    if (text.includes('closed') && type === 'pull') return 'rejected';
    if (text.includes('closed')) return 'closed';
    return 'open';
  }

  function getCurrentUser() {
    const metaEl = document.querySelector('meta[name="user-login"]');
    if (metaEl) return metaEl.getAttribute('content');
    const userEl = document.querySelector('.Header-link--profile img, [data-login]');
    if (userEl) return userEl.getAttribute('data-login') || userEl.getAttribute('alt')?.replace('@', '');
    return null;
  }

  function getIssueAuthor() {
    const authorEl = document.querySelector(
      '.timeline-comment:first-of-type .author, .js-comment-container:first-of-type .author, .gh-header-meta .author, a.author'
    );
    return authorEl ? authorEl.textContent.trim() : null;
  }

  function isAssignedToCurrentUser(currentUser) {
    if (!currentUser) return false;
    const assigneeAreas = Array.from(document.querySelectorAll('[aria-label="Assignees"], .discussion-sidebar-item'));
    return assigneeAreas.some(area => area.textContent.toLowerCase().includes(currentUser.toLowerCase()));
  }

  function buildActivity(info, section, preview = '') {
    return {
      id: `${section}-${info.owner}-${info.repo}-${info.number}`,
      section,
      itemType: info.type,
      repoFullName: `${info.owner}/${info.repo}`,
      number: info.number,
      title: info.title,
      preview,
      url: info.url,
      updatedAt: new Date().toISOString(),
      status: info.status,
      kindLabel: getKindLabel(section, info),
      source: 'live'
    };
  }

  function getKindLabel(section, info) {
    if (section === 'assigned') return `Assigned #${info.number}`;
    if (section === 'pulls') return `PR #${info.number}`;
    if (section === 'opened') return `Opened issue #${info.number}`;
    return info.type === 'pull' ? `Comment on PR #${info.number}` : `Comment on issue #${info.number}`;
  }

  function reportCurrentPageActivity() {
    if (!isIssuePage()) return;

    const info = getIssueInfo();
    const currentUser = getCurrentUser();
    const author = getIssueAuthor();
    const assignedToCurrentUser = isAssignedToCurrentUser(currentUser);
    const signature = `${info.url}:${info.status}:${author || ''}:${assignedToCurrentUser}`;
    if (signature === lastReportedSignature) return;
    lastReportedSignature = signature;

    if (author && currentUser && author.toLowerCase() === currentUser.toLowerCase()) {
      const section = info.type === 'pull' ? 'pulls' : 'opened';
      chrome.runtime.sendMessage({ action: 'TRACK_ACTIVITY', data: buildActivity(info, section) });
    }

    if (info.type === 'issues' && info.status === 'open' && assignedToCurrentUser) {
      chrome.runtime.sendMessage({ action: 'TRACK_ACTIVITY', data: buildActivity(info, 'assigned') });
    }

    if (info.status !== 'open') {
      chrome.runtime.sendMessage({
        action: 'UPDATE_ISSUE_STATUS',
        data: {
          repoFullName: `${info.owner}/${info.repo}`,
          issueNumber: info.number,
          status: info.status
        }
      });
    }
  }

  function observeCommentSubmission() {
    document.addEventListener('submit', (e) => {
      if (!isIssuePage()) return;

      const form = e.target;
      const isCommentForm =
        form.matches('.js-new-comment-form, [action*="comments"]') ||
        form.closest('.timeline-comment-wrapper') ||
        form.querySelector('textarea[name="comment[body]"], textarea.js-comment-field');

      if (!isCommentForm) return;

      const textarea = form.querySelector('textarea[name="comment[body]"], textarea.js-comment-field, .js-comment-field');
      const commentBody = textarea ? textarea.value.trim() : '';
      if (!commentBody) return;

      const info = getIssueInfo();
      const currentUser = getCurrentUser();

      chrome.runtime.sendMessage({
        action: 'TRACK_COMMENT',
        data: {
          id: `comments-${info.owner}-${info.repo}-${info.number}-${Date.now()}`,
          section: 'comments',
          itemType: info.type,
          repoFullName: `${info.owner}/${info.repo}`,
          number: info.number,
          title: info.title,
          preview: commentBody.length > 120 ? `${commentBody.substring(0, 120)}...` : commentBody,
          url: info.url,
          updatedAt: new Date().toISOString(),
          status: info.status,
          kindLabel: getKindLabel('comments', info),
          source: 'live',
          user: currentUser
        }
      });
    });
  }

  function initializeCurrentPage() {
    setTimeout(reportCurrentPageActivity, 500);
  }

  function observePageChanges() {
    const observer = new MutationObserver(() => {
      clearTimeout(mutationTimer);
      mutationTimer = setTimeout(reportCurrentPageActivity, 700);
    });

    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  observeCommentSubmission();
  observePageChanges();
  initializeCurrentPage();

  document.addEventListener('pjax:end', initializeCurrentPage);
  document.addEventListener('turbo:load', initializeCurrentPage);
})();
