(() => {
  const state = { categories: [], stories: [], activeCategory: null, query: '' };
  const $ = (selector) => document.querySelector(selector);
  const categoryList = $('#category-list');
  const storyGrid = $('#story-grid');
  const emptyState = $('#empty-state');
  const noResults = $('#no-results');
  const storyCount = $('#story-count');
  const clearFilter = $('#clear-filter');
  const searchInput = $('#story-search');
  const dialog = $('#player-dialog');
  const player = $('#story-player');
  const toast = $('#site-toast');
  let toastTimer;

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function notify(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2500);
  }

  function renderCategories() {
    const allActive = state.activeCategory === null;
    const chips = [
      `<button type="button" class="category-chip ${allActive ? 'active' : ''}" data-category="all">All stories <small>${state.stories.length}</small></button>`
    ];
    for (const category of state.categories) {
      chips.push(`<button type="button" class="category-chip ${state.activeCategory === category.id ? 'active' : ''}" data-category="${escapeHTML(category.id)}">${escapeHTML(category.nameHi)} <small>${escapeHTML(category.storyCount)}</small></button>`);
    }
    categoryList.innerHTML = chips.join('');
  }

  function filteredStories() {
    const query = state.query.trim().toLocaleLowerCase();
    return state.stories.filter((story) => {
      const matchesCategory = !state.activeCategory || story.categoryId === state.activeCategory;
      const haystack = `${story.title} ${story.description} ${story.categoryHindi} ${story.categoryEnglish}`.toLocaleLowerCase();
      const matchesQuery = !query || haystack.includes(query);
      return matchesCategory && matchesQuery;
    });
  }

  function renderStories() {
    const stories = filteredStories();
    storyCount.textContent = `${stories.length} ${stories.length === 1 ? 'STORY' : 'STORIES'}`;
    clearFilter.hidden = !state.activeCategory && !state.query;
    emptyState.hidden = state.stories.length !== 0;
    noResults.hidden = state.stories.length === 0 || stories.length !== 0;
    storyGrid.hidden = stories.length === 0;
    if (!stories.length) {
      storyGrid.innerHTML = '';
      return;
    }

    storyGrid.innerHTML = stories.map((story) => {
      const poster = story.posterUrl
        ? `<img src="${escapeHTML(story.posterUrl)}" alt="Poster for ${escapeHTML(story.title)}" loading="lazy">`
        : `<div class="poster-fallback" aria-hidden="true">क</div>`;
      const date = story.createdAt ? new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(new Date(story.createdAt)) : '';
      return `<article class="story-card" data-story-id="${escapeHTML(story.id)}" tabindex="0" role="button" aria-label="Play ${escapeHTML(story.title)}">
        <div class="story-poster">${poster}<span class="play-mark" aria-hidden="true">▶</span></div>
        <div class="story-card-body">
          <div class="story-card-meta"><span>${escapeHTML(story.categoryEnglish)}</span><span>${escapeHTML(date)}</span></div>
          <h3>${escapeHTML(story.title)}</h3>
          <p>${escapeHTML(story.description || 'A KATHA short story.')}</p>
        </div>
      </article>`;
    }).join('');
  }

  function playStory(story) {
    if (!story) return;
    $('#player-category').textContent = `${story.categoryHindi} · ${story.categoryEnglish}`;
    $('#player-title').textContent = story.title;
    $('#player-description').textContent = story.description || '';
    player.src = story.videoUrl;
    dialog.showModal();
    player.play().catch(() => {});
  }

  async function loadCatalog() {
    try {
      const response = await fetch('/api/public/catalog', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Could not load stories.');
      const data = await response.json();
      state.categories = data.categories || [];
      state.stories = data.stories || [];
      renderCategories();
      renderStories();
    } catch (error) {
      categoryList.innerHTML = '<span class="category-loading">Categories are temporarily unavailable.</span>';
      storyGrid.hidden = true;
      emptyState.hidden = false;
      emptyState.querySelector('h3').textContent = 'A quick pause.';
      emptyState.querySelector('p:last-child').textContent = 'The story library could not be reached. Please refresh the page.';
      notify(error.message);
    }
  }

  categoryList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    state.activeCategory = button.dataset.category === 'all' ? null : button.dataset.category;
    renderCategories();
    renderStories();
    $('#library-title').innerHTML = state.activeCategory
      ? `Stories in <span>${escapeHTML(state.categories.find(item => item.id === state.activeCategory)?.nameEn || 'this category')}.</span>`
      : 'The story <span>library.</span>';
    $('#library').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  storyGrid.addEventListener('click', (event) => {
    const card = event.target.closest('[data-story-id]');
    if (card) playStory(state.stories.find((story) => story.id === card.dataset.storyId));
  });

  storyGrid.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('[data-story-id]');
    if (!card) return;
    event.preventDefault();
    playStory(state.stories.find((story) => story.id === card.dataset.storyId));
  });

  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    renderStories();
  });

  clearFilter.addEventListener('click', () => {
    state.activeCategory = null;
    state.query = '';
    searchInput.value = '';
    $('#library-title').innerHTML = 'The story <span>library.</span>';
    renderCategories();
    renderStories();
  });

  function closePlayer() {
    player.pause();
    player.removeAttribute('src');
    player.load();
    if (dialog.open) dialog.close();
  }
  $('#player-close').addEventListener('click', closePlayer);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closePlayer();
  });
  dialog.addEventListener('close', () => {
    player.pause();
    player.removeAttribute('src');
    player.load();
  });

  const mobileMenu = $('#mobile-menu');
  mobileMenu.addEventListener('click', () => {
    const nav = $('.main-nav');
    const expanded = mobileMenu.getAttribute('aria-expanded') === 'true';
    mobileMenu.setAttribute('aria-expanded', String(!expanded));
    nav.classList.toggle('open', !expanded);
  });
  $('.main-nav').addEventListener('click', (event) => {
    if (event.target.closest('a')) {
      $('.main-nav').classList.remove('open');
      mobileMenu.setAttribute('aria-expanded', 'false');
    }
  });
  $('#year').textContent = new Date().getFullYear();
  loadCatalog();
})();
