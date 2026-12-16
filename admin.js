(() => {
  const $ = (selector) => document.querySelector(selector);
  const state = { email: '', csrfToken: '', categories: [], stories: [], editingId: null, maxVideoMb: 512 };
  const loginView = $('#admin-login');
  const appView = $('#admin-app');
  const editor = $('#story-editor');
  const toast = $('#admin-toast');
  let toastTimer;
  let previewUrl = null;

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function notify(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  }

  async function request(url, options = {}) {
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    let body = options.body;
    if (body && !(body instanceof FormData) && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    if (options.method && !['GET', 'HEAD'].includes(options.method.toUpperCase()) && state.csrfToken) {
      headers['X-CSRF-Token'] = state.csrfToken;
    }
    const response = await fetch(url, { ...options, headers, body, credentials: 'same-origin' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  function setLoginMessage(message) {
    $('#login-message').textContent = message || '';
  }

  function showLogin() {
    appView.hidden = true;
    loginView.hidden = false;
    $('#login-password').value = '';
    setLoginMessage('');
  }

  function showApp() {
    loginView.hidden = true;
    appView.hidden = false;
    $('#admin-email').textContent = state.email;
  }

  async function loadState() {
    const [catalog, dashboard] = await Promise.all([
      request('/api/admin/catalog'),
      request('/api/admin/dashboard')
    ]);
    state.categories = catalog.categories || [];
    state.stories = catalog.stories || [];
    const stats = dashboard.stats || {};
    $('#stat-total').textContent = stats.total || 0;
    $('#stat-published').textContent = stats.published || 0;
    $('#stat-drafts').textContent = stats.drafts || 0;
    $('#stat-featured').textContent = stats.featured || 0;
    $('#category-total').textContent = `${state.categories.length} CATEGORIES`;
    renderStoryLists();
    renderCategories();
    renderCategoryOptions();
  }

  function showPanel(name) {
    document.querySelectorAll('.admin-panel').forEach((panel) => { panel.hidden = panel.id !== `panel-${name}`; });
    document.querySelectorAll('.side-nav').forEach((button) => button.classList.toggle('active', button.dataset.panel === name));
    const titles = { overview: 'Overview', stories: 'Stories', categories: 'Categories' };
    $('#panel-title').textContent = titles[name] || 'Overview';
    if (window.innerWidth < 760) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function storyRow(story, compact = false) {
    const poster = story.posterUrl
      ? `<img src="${escapeHTML(story.posterUrl)}" alt="" loading="lazy">`
      : 'क';
    const status = story.published ? '<span class="status-pill live">Published</span>' : '<span class="status-pill">Draft</span>';
    const featured = story.featured ? '<span class="status-pill featured">Featured</span>' : '';
    return `<article class="admin-story-row" data-story-id="${escapeHTML(story.id)}">
      <div class="admin-story-thumb">${poster}</div>
      <div class="admin-story-main"><h3>${escapeHTML(story.title)}</h3><p>${status}${featured}${escapeHTML(story.categoryEnglish || '')}</p></div>
      <div class="admin-story-actions">
        ${compact ? '' : `<button class="row-action" data-action="${story.published ? 'unpublish' : 'publish'}">${story.published ? 'Unpublish' : 'Publish'}</button>`}
        <button class="row-action" data-action="edit">Edit</button>
        ${compact ? '' : `<button class="row-action danger" data-action="delete">Delete</button>`}
      </div>
    </article>`;
  }

  function renderStoryLists() {
    const recent = [...state.stories].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
    $('#recent-stories').innerHTML = recent.length
      ? recent.map((story) => storyRow(story, true)).join('')
      : '<div class="admin-empty"><span>∅</span><h3>No stories yet.</h3><p>Your first published story will show up here.</p></div>';

    const query = ($('#admin-story-search')?.value || '').trim().toLowerCase();
    const filter = $('#admin-story-filter')?.value || 'all';
    const filtered = [...state.stories]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .filter((story) => {
        const matchesQuery = !query || `${story.title} ${story.description} ${story.categoryEnglish} ${story.categoryHindi}`.toLowerCase().includes(query);
        const matchesFilter = filter === 'all' || (filter === 'published' && story.published) || (filter === 'draft' && !story.published) || (filter === 'featured' && story.featured);
        return matchesQuery && matchesFilter;
      });
    $('#all-stories').innerHTML = filtered.map((story) => storyRow(story)).join('');
    $('#admin-stories-empty').hidden = state.stories.length !== 0;
    $('#all-stories').hidden = state.stories.length === 0;
    if (state.stories.length && !filtered.length) {
      $('#all-stories').innerHTML = '<div class="admin-empty"><h3>No matching stories.</h3><p>Try another search or filter.</p></div>';
      $('#all-stories').hidden = false;
    }
  }

  function renderCategories() {
    $('#admin-category-list').innerHTML = state.categories.map((category) => `
      <div class="category-admin-row" data-category-id="${escapeHTML(category.id)}">
        <div><strong>${escapeHTML(category.nameHi)}</strong><small>${escapeHTML(category.nameEn)}</small></div>
        ${category.isSystem ? '<span class="category-locked">BUILT IN</span>' : '<button type="button" class="row-action danger" data-action="delete-category">Remove</button>'}
      </div>`).join('');
  }

  function renderCategoryOptions(selectedId = '') {
    const select = $('#story-category');
    select.innerHTML = state.categories.map((category) => `<option value="${escapeHTML(category.id)}">${escapeHTML(category.nameHi)} · ${escapeHTML(category.nameEn)}</option>`).join('');
    if (selectedId) select.value = selectedId;
  }

  async function checkSession() {
    try {
      const [me, config] = await Promise.all([
        request('/api/admin/me'),
        request('/api/public/config')
      ]);
      state.email = me.email;
      state.csrfToken = me.csrfToken;
      state.maxVideoMb = config.maxVideoMb || 512;
      $('#video-limit-label').textContent = state.maxVideoMb;
      showApp();
      await loadState();
    } catch {
      showLogin();
    }
  }

  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = event.currentTarget.querySelector('button[type="submit"]');
    submit.disabled = true;
    setLoginMessage('Signing in…');
    try {
      const result = await request('/api/admin/login', {
        method: 'POST',
        body: { email: $('#login-email').value, password: $('#login-password').value }
      });
      state.email = result.email;
      state.csrfToken = result.csrfToken;
      const config = await request('/api/public/config');
      state.maxVideoMb = config.maxVideoMb || 512;
      $('#video-limit-label').textContent = state.maxVideoMb;
      showApp();
      await loadState();
    } catch (error) {
      setLoginMessage(error.message);
    } finally {
      submit.disabled = false;
    }
  });

  $('#logout-button').addEventListener('click', async () => {
    try {
      await request('/api/admin/logout', { method: 'POST' });
    } catch (error) {
      notify(error.message);
    }
    state.csrfToken = '';
    state.email = '';
    showLogin();
  });

  document.querySelectorAll('.side-nav').forEach((button) => button.addEventListener('click', () => showPanel(button.dataset.panel)));
  document.querySelectorAll('[data-go-panel]').forEach((button) => button.addEventListener('click', () => showPanel(button.dataset.goPanel)));
  $('#admin-story-search').addEventListener('input', renderStoryLists);
  $('#admin-story-filter').addEventListener('change', renderStoryLists);

  function resetEditor() {
    $('#story-form').reset();
    $('#story-id').value = '';
    state.editingId = null;
    $('#editor-title').innerHTML = 'Add a <span>new story.</span>';
    $('#story-video').required = true;
    $('#story-video').value = '';
    $('#story-poster').value = '';
    $('#remove-poster-wrap').hidden = true;
    $('#poster-preview').innerHTML = '<span>POSTER PREVIEW</span><div>No image selected</div>';
    $('#upload-progress').hidden = true;
    $('#editor-message').textContent = '';
    $('#save-story-button').disabled = false;
    $('#save-story-button').innerHTML = 'Save story <span aria-hidden="true">→</span>';
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    renderCategoryOptions();
  }

  function openNewStory() {
    resetEditor();
    if (!state.categories.length) {
      notify('Add a category before creating a story.');
      showPanel('categories');
      return;
    }
    editor.showModal();
  }

  function openEditStory(story) {
    if (!story) return;
    resetEditor();
    state.editingId = story.id;
    $('#story-id').value = story.id;
    $('#editor-title').innerHTML = 'Edit your <span>story.</span>';
    $('#story-title').value = story.title;
    $('#story-description').value = story.description || '';
    renderCategoryOptions(story.categoryId);
    $('#story-published').checked = story.published;
    $('#story-featured').checked = story.featured;
    $('#story-video').required = false;
    $('#remove-poster-wrap').hidden = !story.posterUrl;
    $('#poster-preview').innerHTML = `<span>POSTER PREVIEW</span><div>${story.posterUrl ? `<img src="${escapeHTML(story.posterUrl)}" alt="Current poster">` : 'No image selected'}</div>`;
    $('#save-story-button').innerHTML = 'Save changes <span aria-hidden="true">→</span>';
    editor.showModal();
  }

  $('#open-new-story').addEventListener('click', openNewStory);
  $('#open-new-story-secondary').addEventListener('click', openNewStory);
  $('#empty-add-story').addEventListener('click', openNewStory);
  $('#close-editor').addEventListener('click', () => editor.close());
  $('#cancel-editor').addEventListener('click', () => editor.close());
  editor.addEventListener('close', resetEditor);

  $('#story-poster').addEventListener('change', () => {
    const file = $('#story-poster').files?.[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) return;
    previewUrl = URL.createObjectURL(file);
    $('#poster-preview').innerHTML = `<span>POSTER PREVIEW</span><div><img src="${previewUrl}" alt="Selected poster preview"></div>`;
  });

  function saveWithProgress(url, formData, method = 'POST') {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('X-CSRF-Token', state.csrfToken);
      xhr.upload.addEventListener('progress', (event) => {
        if (!event.lengthComputable) return;
        const percent = Math.round((event.loaded / event.total) * 100);
        $('#upload-percent').textContent = `${percent}%`;
        $('#progress-fill').style.width = `${percent}%`;
        $('#upload-status').textContent = percent >= 100 ? 'Processing story…' : 'Uploading video…';
      });
      xhr.addEventListener('load', () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* non-JSON response */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new Error(data.error || 'Could not save this story.'));
      });
      xhr.addEventListener('error', () => reject(new Error('Network error while uploading.')));
      xhr.addEventListener('abort', () => reject(new Error('Upload cancelled.')));
      xhr.send(formData);
    });
  }

  $('#story-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const id = $('#story-id').value;
    const video = $('#story-video').files?.[0];
    const poster = $('#story-poster').files?.[0];
    if (!id && !video) {
      $('#editor-message').textContent = 'Choose a video file to create a story.';
      return;
    }
    if (video && video.size > state.maxVideoMb * 1024 * 1024) {
      $('#editor-message').textContent = `This video is larger than the ${state.maxVideoMb} MB upload limit.`;
      return;
    }
    const formData = new FormData();
    formData.append('title', $('#story-title').value);
    formData.append('description', $('#story-description').value);
    formData.append('categoryId', $('#story-category').value);
    formData.append('published', String($('#story-published').checked));
    formData.append('featured', String($('#story-featured').checked));
    if (video) formData.append('video', video);
    if (poster) formData.append('poster', poster);
    if ($('#remove-poster').checked) formData.append('removePoster', 'true');

    const saveButton = $('#save-story-button');
    saveButton.disabled = true;
    $('#editor-message').textContent = '';
    $('#upload-progress').hidden = Boolean(!video && !poster);
    $('#upload-status').textContent = video || poster ? 'Preparing upload…' : 'Saving changes…';
    $('#upload-percent').textContent = '0%';
    $('#progress-fill').style.width = '0%';
    try {
      await saveWithProgress(id ? `/api/admin/stories/${encodeURIComponent(id)}` : '/api/admin/stories', formData, id ? 'PUT' : 'POST');
      editor.close();
      await loadState();
      notify(id ? 'Story updated.' : 'Story added to your library.');
    } catch (error) {
      $('#editor-message').textContent = error.message;
      $('#upload-progress').hidden = true;
    } finally {
      saveButton.disabled = false;
    }
  });

  async function quickUpdate(story, changes) {
    const formData = new FormData();
    formData.append('title', story.title);
    formData.append('description', story.description || '');
    formData.append('categoryId', story.categoryId);
    formData.append('published', String(changes.published ?? story.published));
    formData.append('featured', String(changes.featured ?? story.featured));
    await saveWithProgress(`/api/admin/stories/${encodeURIComponent(story.id)}`, formData, 'PUT');
    await loadState();
  }

  async function handleStoryAction(event) {
    const button = event.target.closest('[data-action]');
    const row = event.target.closest('[data-story-id]');
    if (!button || !row) return;
    const story = state.stories.find((item) => item.id === row.dataset.storyId);
    if (!story) return;
    const action = button.dataset.action;
    try {
      if (action === 'edit') return openEditStory(story);
      if (action === 'delete') {
        if (!window.confirm(`Delete “${story.title}”? This also removes its uploaded files.`)) return;
        await request(`/api/admin/stories/${encodeURIComponent(story.id)}`, { method: 'DELETE' });
        await loadState();
        notify('Story deleted.');
      }
      if (action === 'publish' || action === 'unpublish') {
        await quickUpdate(story, { published: action === 'publish' });
        notify(action === 'publish' ? 'Story is now live.' : 'Story moved to drafts.');
      }
    } catch (error) {
      notify(error.message);
    }
  }
  $('#all-stories').addEventListener('click', handleStoryAction);
  $('#recent-stories').addEventListener('click', handleStoryAction);

  $('#category-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = $('#category-message');
    message.textContent = '';
    try {
      await request('/api/admin/categories', {
        method: 'POST',
        body: { nameHi: $('#category-hi').value, nameEn: $('#category-en').value }
      });
      $('#category-form').reset();
      await loadState();
      message.style.color = '#426044';
      message.textContent = 'Category added.';
    } catch (error) {
      message.style.color = '#a32b2b';
      message.textContent = error.message;
    }
  });

  $('#admin-category-list').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action="delete-category"]');
    const row = event.target.closest('[data-category-id]');
    if (!button || !row) return;
    const category = state.categories.find((item) => item.id === row.dataset.categoryId);
    if (!category || !window.confirm(`Remove the category “${category.nameEn}”?`)) return;
    try {
      await request(`/api/admin/categories/${encodeURIComponent(category.id)}`, { method: 'DELETE' });
      await loadState();
      notify('Category removed.');
    } catch (error) {
      notify(error.message);
    }
  });

  checkSession();
})();
