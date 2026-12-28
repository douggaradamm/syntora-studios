(() => {
  'use strict';

  const config = window.SYNTORA_SUPABASE_CONFIG || {};
  const configured = Boolean(
    window.supabase &&
    config.url && config.url.includes('.supabase.co') && !config.url.includes('YOUR_PROJECT') &&
    config.anonKey && config.anonKey !== 'YOUR_SUPABASE_ANON_KEY'
  );
  const db = configured ? window.supabase.createClient(config.url, config.anonKey) : null;
  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const loginForm = document.getElementById('loginForm');
  const loginMessage = document.getElementById('loginMessage');
  const viewContent = document.getElementById('viewContent');
  const viewTitle = document.getElementById('viewTitle');
  const titles = { overview: 'Vue d’ensemble', leads: 'Demandes', pricing: 'Tarifs', reviews: 'Avis clients' };
  const labels = { new: 'Nouvelle', contacted: 'Contactée', negotiating: 'En discussion', won: 'Gagnée', lost: 'Perdue' };
  let currentView = 'overview';
  let leads = [];

  document.getElementById('setupNotice').hidden = configured;
  document.getElementById('loginButton').addEventListener('click', () => {
    if (!configured) setLoginMessage('Le service de connexion n’est pas encore configuré. Consultez le guide ci-dessous.');
  });

  function setLoginMessage(message, success = false) {
    loginMessage.textContent = message;
    loginMessage.classList.toggle('success', success);
  }

  function isAdmin(user) {
    return user?.app_metadata?.role === 'admin';
  }

  async function enterAdmin(user) {
    if (!isAdmin(user)) {
      await db.auth.signOut();
      loginView.hidden = false;
      dashboardView.hidden = true;
      setLoginMessage('Ce compte n’a pas le rôle administrateur. Demandez à un responsable de configurer l’accès.');
      return;
    }
    document.getElementById('adminEmail').textContent = user.email || 'Administrateur';
    loginView.hidden = true;
    dashboardView.hidden = false;
    await setView('overview');
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!db) {
      setLoginMessage('Le service de connexion n’est pas configuré. Consultez ADMIN_SETUP.md.');
      return;
    }
    const button = document.getElementById('loginButton');
    const form = new FormData(loginForm);
    button.disabled = true;
    setLoginMessage('Connexion en cours…');
    try {
      const { data, error } = await db.auth.signInWithPassword({
        email: String(form.get('email') || '').trim(),
        password: String(form.get('password') || '')
      });
      if (error) throw error;
      await enterAdmin(data.user);
    } catch (error) {
      console.error('Admin sign-in failed', error);
      setLoginMessage('Connexion impossible. Vérifiez vos identifiants et la configuration Supabase.');
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('logoutButton').addEventListener('click', async () => {
    if (db) await db.auth.signOut();
    dashboardView.hidden = true;
    loginView.hidden = false;
    loginForm.reset();
    setLoginMessage('Vous êtes déconnecté.', true);
  });

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.view));
  });

  async function setView(name) {
    if (!titles[name]) return;
    currentView = name;
    viewTitle.textContent = titles[name];
    document.querySelectorAll('[data-view]').forEach((button) => {
      button.classList.toggle('active', button.dataset.view === name);
    });
    viewContent.innerHTML = '<p class="loading">Chargement…</p>';
    if (!db) {
      viewContent.innerHTML = '<div class="error-panel">Supabase n’est pas configuré.</div>';
      return;
    }
    if (name === 'pricing') {
      await renderPricing();
      return;
    }
    if (name === 'reviews') {
      await renderReviews();
      return;
    }
    const result = await fetchLeads();
    if (!result.ok) {
      viewContent.innerHTML = '<div class="error-panel">Impossible de charger les demandes. Vérifiez la table leads et ses règles RLS.</div>';
      return;
    }
    leads = result.data;
    document.getElementById('leadBadge').textContent = String(leads.filter((lead) => lead.status === 'new').length);
    if (name === 'overview') renderOverview();
    else renderLeads();
  }

  async function renderReviews() {
    let rows;
    try {
      const { data, error } = await db.from('reviews').select('id,display_name,rating,comment,status,created_at').order('created_at', { ascending: false }).limit(500);
      if (error) throw error;
      rows = data || [];
    } catch (error) {
      console.error('Could not load reviews', error);
      viewContent.innerHTML = '<div class="error-panel">Impossible de charger les avis. Vérifiez la table reviews et ses règles RLS.</div>';
      return;
    }
    document.getElementById('reviewBadge').textContent = String(rows.filter((review) => review.status === 'pending').length);
    viewContent.innerHTML = `<div class="content-heading"><div><h2>Modération des avis</h2><p>Les avis publiés apparaissent sur le site. Les avis en attente restent privés.</p></div><button class="small-button" id="refreshReviews" type="button">Actualiser</button></div>
      <div class="table-wrap"><table><thead><tr><th>Avis</th><th>Note</th><th>Statut</th><th>Reçu le</th><th>Actions</th></tr></thead><tbody>${rows.length ? rows.map((review) => `<tr data-review-id="${escapeHtml(review.id)}"><td><strong>${escapeHtml(review.display_name)}</strong><div class="lead-description">${escapeHtml(review.comment)}</div></td><td>${'★'.repeat(Number(review.rating))}${'☆'.repeat(5 - Number(review.rating))} (${Number(review.rating)}/5)</td><td>${escapeHtml(review.status)}</td><td>${formatDate(review.created_at)}</td><td><button class="small-button publish-review" type="button">${review.status === 'published' ? 'Dépublier' : 'Publier'}</button> <button class="small-button danger delete-review" type="button">Supprimer</button></td></tr>`).join('') : '<tr><td colspan="5">Aucun avis reçu pour le moment.</td></tr>'}</tbody></table></div>`;
    document.getElementById('refreshReviews').addEventListener('click', () => setView('reviews'));
    viewContent.querySelectorAll('[data-review-id]').forEach((row) => {
      row.querySelector('.publish-review').addEventListener('click', async (event) => {
        const review = rows.find((item) => String(item.id) === row.dataset.reviewId);
        const status = review.status === 'published' ? 'pending' : 'published';
        event.currentTarget.disabled = true;
        try {
          const { error } = await db.from('reviews').update({ status }).eq('id', row.dataset.reviewId);
          if (error) throw error;
          await setView('reviews');
        } catch (error) {
          console.error('Could not update review', error);
          window.alert('Mise à jour impossible. Vérifiez les autorisations Supabase.');
        }
      });
      row.querySelector('.delete-review').addEventListener('click', async () => {
        if (!window.confirm('Supprimer cet avis définitivement ?')) return;
        try {
          const { error } = await db.from('reviews').delete().eq('id', row.dataset.reviewId);
          if (error) throw error;
          await setView('reviews');
        } catch (error) {
          console.error('Could not delete review', error);
          window.alert('Suppression impossible. Vérifiez les autorisations Supabase.');
        }
      });
    });
  }
  async function fetchLeads() {
    try {
      const { data, error } = await db.from('leads').select('*').order('created_at', { ascending: false }).limit(1000);
      if (error) throw error;
      return { ok: true, data: data || [] };
    } catch (error) {
      console.error('Could not load leads', error);
      return { ok: false, data: [] };
    }
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('fr-FR');
  }

  function leadSummaryTable(items) {
    if (!items.length) return '<div class="empty">Aucune demande pour le moment.</div>';
    return `<div class="table-wrap"><table><thead><tr><th>Contact</th><th>Service</th><th>Budget</th><th>Reçue le</th><th>Statut</th></tr></thead><tbody>${items.map((lead) => `<tr><td><strong>${escapeHtml(lead.name)}</strong><div class="lead-description">${escapeHtml(lead.email)}</div></td><td>${escapeHtml(lead.service || lead.category || '—')}</td><td>${escapeHtml(lead.budget || '—')}</td><td>${formatDate(lead.created_at)}</td><td>${escapeHtml(labels[lead.status] || lead.status || labels.new)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function renderOverview() {
    const newCount = leads.filter((lead) => lead.status === 'new').length;
    const contactedCount = leads.filter((lead) => ['contacted', 'negotiating'].includes(lead.status)).length;
    viewContent.innerHTML = `<section class="overview-hero" aria-labelledby="overviewHeadline">
      <div class="hero-copy"><span class="eyebrow">VOTRE STUDIO DIGITAL</span><h2 id="overviewHeadline">Chaque détail<br><em>fait la différence.</em></h2><p>Gardez votre site clair, soigné et à jour depuis un seul espace.</p><a class="hero-link" href="./index.html" target="_blank" rel="noopener">Voir le site public ↗</a></div>
    </section>
    <section class="metrics" aria-label="État du site">
      <article class="metric"><div class="metric-label">Publication</div><div class="metric-value">En ligne</div><div class="metric-note">Site public accessible</div></article>
      <article class="metric"><div class="metric-label">Espace de gestion</div><div class="metric-value">3 sections</div><div class="metric-note">Demandes · tarifs · avis</div></article>
      <article class="metric"><div class="metric-label">Nouvelles demandes</div><div class="metric-value">${newCount}</div><div class="metric-note">${contactedCount} demande${contactedCount === 1 ? '' : 's'} en cours</div></article>
    </section>
    <div class="overview-bottom">
      <section class="overview-card"><span class="eyebrow">FLUX DE TRAVAIL</span><h2>Consulter → mettre à jour → publier</h2><div class="workflow-list"><div><span>01</span>Suivez les messages reçus et leurs statuts.</div><div><span>02</span>Modifiez les tarifs affichés sur le site.</div><div><span>03</span>Modérez les avis avant leur publication.</div></div></section>
      <section class="overview-card"><span class="eyebrow">ACCÈS RAPIDE</span><h2>Reprendre où vous en étiez</h2><div class="quick-links"><button type="button" data-quick-view="leads">Gérer les demandes <span>↗</span></button><button type="button" data-quick-view="pricing">Modifier les tarifs <span>↗</span></button><button type="button" data-quick-view="reviews">Modérer les avis <span>↗</span></button></div></section>
    </div>
    <div class="content-heading"><div><h2>Dernières demandes</h2><p>Les cinq demandes les plus récentes.</p></div><button class="small-button" id="overviewLeads" type="button">Voir toutes les demandes →</button></div>
    ${leadSummaryTable(leads.slice(0, 5))}`;
    document.getElementById('overviewLeads').addEventListener('click', () => setView('leads'));
    viewContent.querySelectorAll('[data-quick-view]').forEach((button) => {
      button.addEventListener('click', () => setView(button.dataset.quickView));
    });
  }

  function filteredLeads() {
    const query = (document.getElementById('leadSearch')?.value || '').trim().toLocaleLowerCase('fr');
    const status = document.getElementById('statusFilter')?.value || 'all';
    return leads.filter((lead) => {
      const haystack = [lead.name, lead.business_name, lead.email, lead.phone, lead.service, lead.category, lead.description, lead.notes].join(' ').toLocaleLowerCase('fr');
      return (!query || haystack.includes(query)) && (status === 'all' || lead.status === status);
    });
  }

  function renderLeadRows() {
    const body = document.getElementById('leadRows');
    if (!body) return;
    const rows = filteredLeads();
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="7">Aucune demande ne correspond à ces filtres.</td></tr>';
      return;
    }
    body.innerHTML = rows.map((lead) => `<tr class="lead-row" data-id="${escapeHtml(lead.id)}">
      <td><strong>${escapeHtml(lead.name)}</strong><div class="lead-description">${escapeHtml(lead.description || '')}</div></td>
      <td>${escapeHtml(lead.business_name || '—')}<div class="lead-description">${escapeHtml(lead.email)}</div>${lead.phone ? `<div class="lead-description">${escapeHtml(lead.phone)}</div>` : ''}</td>
      <td>${escapeHtml(lead.service || lead.category || '—')}<div class="lead-description">${escapeHtml(lead.budget || '')}</div></td>
      <td>${formatDate(lead.created_at)}</td>
      <td class="lead-controls"><select class="lead-status" aria-label="Statut de ${escapeHtml(lead.name)}">${Object.entries(labels).map(([key, label]) => `<option value="${key}" ${lead.status === key ? 'selected' : ''}>${label}</option>`).join('')}</select></td>
      <td class="lead-controls"><textarea class="lead-notes" aria-label="Notes pour ${escapeHtml(lead.name)}">${escapeHtml(lead.notes || '')}</textarea><button type="button" class="small-button save-lead">Enregistrer</button></td>
      <td><button type="button" class="small-button danger delete-lead">Supprimer</button></td>
    </tr>`).join('');

    body.querySelectorAll('.lead-row').forEach((row) => {
      row.querySelector('.save-lead').addEventListener('click', async () => {
        const id = row.dataset.id;
        const status = row.querySelector('.lead-status').value;
        const notes = row.querySelector('.lead-notes').value;
        const button = row.querySelector('.save-lead');
        button.disabled = true;
        try {
          const { error } = await db.from('leads').update({ status, notes }).eq('id', id);
          if (error) throw error;
          const lead = leads.find((item) => String(item.id) === id);
          if (lead) Object.assign(lead, { status, notes });
          document.getElementById('leadBadge').textContent = String(leads.filter((item) => item.status === 'new').length);
          button.textContent = 'Enregistré';
          window.setTimeout(() => { if (button.isConnected) button.textContent = 'Enregistrer'; }, 1400);
        } catch (error) {
          console.error('Could not update lead', error);
          window.alert('Enregistrement impossible. Vérifiez les autorisations Supabase.');
        } finally {
          button.disabled = false;
        }
      });
      row.querySelector('.delete-lead').addEventListener('click', async () => {
        if (!window.confirm(`Supprimer la demande de ${row.querySelector('strong').textContent} ?`)) return;
        try {
          const { error } = await db.from('leads').delete().eq('id', row.dataset.id);
          if (error) throw error;
          leads = leads.filter((item) => String(item.id) !== row.dataset.id);
          renderLeadRows();
          document.getElementById('leadBadge').textContent = String(leads.filter((item) => item.status === 'new').length);
        } catch (error) {
          console.error('Could not delete lead', error);
          window.alert('Suppression impossible. Vérifiez les autorisations Supabase.');
        }
      });
    });
  }

  function renderLeads() {
    viewContent.innerHTML = `<div class="content-heading"><div><h2>Suivi des demandes</h2><p>Recherchez, filtrez, mettez à jour ou exportez les contacts reçus.</p></div><div class="toolbar"><button id="refreshLeads" type="button">Actualiser</button><button id="exportLeads" type="button">Exporter CSV ↓</button></div></div>
      <div class="toolbar" style="margin-bottom:14px"><input id="leadSearch" type="search" placeholder="Rechercher un nom, une adresse e-mail…" aria-label="Rechercher une demande"><select id="statusFilter" aria-label="Filtrer par statut"><option value="all">Tous les statuts</option>${Object.entries(labels).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select><span class="spacer"></span><span id="leadCount" class="muted"></span></div>
      <div class="table-wrap"><table><thead><tr><th>Contact / message</th><th>Entreprise</th><th>Service / budget</th><th>Date</th><th>Statut</th><th>Notes internes</th><th>Action</th></tr></thead><tbody id="leadRows"></tbody></table></div>`;
    document.getElementById('leadSearch').addEventListener('input', renderLeadRows);
    document.getElementById('statusFilter').addEventListener('change', renderLeadRows);
    document.getElementById('refreshLeads').addEventListener('click', () => setView('leads'));
    document.getElementById('exportLeads').addEventListener('click', exportLeads);
    renderLeadRows();
  }

  function exportLeads() {
    const columns = ['name', 'business_name', 'email', 'phone', 'service', 'category', 'budget', 'description', 'status', 'notes', 'created_at'];
    const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [columns.join(','), ...filteredLeads().map((lead) => columns.map((key) => quote(lead[key])).join(','))].join('\r\n');
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `syntora-demandes-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function renderPricing() {
    let rows;
    try {
      const { data, error } = await db.from('pricing').select('plan,price');
      if (error) throw error;
      rows = data || [];
    } catch (error) {
      console.error('Could not load pricing', error);
      viewContent.innerHTML = '<div class="error-panel">Impossible de charger les tarifs. Vérifiez la table pricing et ses règles RLS.</div>';
      return;
    }
    const values = { starter: '1 500 – 2 000 MAD', business: '2 500 – 4 000 MAD', premium: 'À partir de 5 000 MAD' };
    rows.forEach((row) => { if (Object.hasOwn(values, row.plan)) values[row.plan] = row.price; });
    const names = { starter: 'Starter', business: 'Business', premium: 'Premium' };
    viewContent.innerHTML = `<div class="content-heading"><div><h2>Tarifs affichés sur le site</h2><p>Les valeurs enregistrées sont synchronisées avec la section Tarifs du site public.</p></div></div>
      <div class="price-grid">${Object.entries(values).map(([plan, price]) => `<section class="price-card"><h2>${names[plan]}</h2><label for="price-${plan}">Prix affiché</label><input class="price-input" id="price-${plan}" data-plan="${plan}" value="${escapeHtml(price)}"></section>`).join('')}</div>
      <div class="save-row"><button class="primary" id="savePrices" type="button">Enregistrer les tarifs ↗</button><span class="save-status" id="priceStatus" role="status"></span></div>`;
    document.getElementById('savePrices').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const priceRows = [...viewContent.querySelectorAll('.price-input')].map((input) => ({ plan: input.dataset.plan, price: input.value.trim() }));
      if (priceRows.some((row) => !row.price)) {
        document.getElementById('priceStatus').textContent = 'Chaque tarif doit contenir une valeur.';
        return;
      }
      button.disabled = true;
      try {
        const { error } = await db.from('pricing').upsert(priceRows, { onConflict: 'plan' });
        if (error) throw error;
        document.getElementById('priceStatus').textContent = 'Tarifs enregistrés.';
      } catch (error) {
        console.error('Could not save pricing', error);
        document.getElementById('priceStatus').textContent = 'Enregistrement impossible. Vérifiez les règles RLS.';
      } finally {
        button.disabled = false;
      }
    });
  }

  async function restoreSession() {
    if (!db) return;
    try {
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      const user = data.session?.user;
      if (user) await enterAdmin(user);
    } catch (error) {
      console.error('Could not restore admin session', error);
    }
  }

  restoreSession();
})();
