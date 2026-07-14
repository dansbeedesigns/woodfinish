/* WoodFinish.org — Wizard Logic
   Handles: step navigation, answer collection, decision tree evaluation,
   result rendering, URL hash encoding/decoding, print, copy-link, tooltip system.
*/

(function () {
  'use strict';

  // ============================================================
  // STATE
  // ============================================================
  var state = {
    step: 1,
    totalSteps: 5,
    answers: {
      project: null,     // single value
      ppe: [],           // multi-select
      wood: null,        // single value
      look: null,        // single value
      priorities: []     // multi-select, max 2
    },
    finishesData: null,
    pathsData: null,
    loaded: false
  };

  // ============================================================
  // DATA LOADING
  // ============================================================
  function loadData(callback) {
    if (state.loaded) { callback(); return; }
    var finishesLoaded = false;
    var pathsLoaded = false;

    function check() {
      if (finishesLoaded && pathsLoaded) {
        state.loaded = true;
        callback();
      }
    }

    fetch('/data/finishes.json')
      .then(function (r) { return r.json(); })
      .then(function (d) { state.finishesData = d; finishesLoaded = true; check(); })
      .catch(function (e) { console.error('Failed to load finishes.json', e); });

    fetch('/data/paths.json')
      .then(function (r) { return r.json(); })
      .then(function (d) { state.pathsData = d; pathsLoaded = true; check(); })
      .catch(function (e) { console.error('Failed to load paths.json', e); });
  }

  // ============================================================
  // URL HASH ENCODING / DECODING
  // Encode: #q=furniture|respirator,brushes|raw|natural|durability,ease
  // ============================================================
  function encodeAnswers(answers) {
    var parts = [
      answers.project || '',
      (answers.ppe || []).join(','),
      answers.wood || '',
      answers.look || '',
      (answers.priorities || []).join(',')
    ];
    return '#q=' + parts.map(encodeURIComponent).join('|');
  }

  function decodeHash(hash) {
    if (!hash || hash.indexOf('#q=') !== 0) return null;
    var raw = hash.slice(3); // remove '#q='
    var parts = raw.split('|').map(decodeURIComponent);
    if (parts.length < 5) return null;
    return {
      project:    parts[0] || null,
      ppe:        parts[1] ? parts[1].split(',').filter(Boolean) : [],
      wood:       parts[2] || null,
      look:       parts[3] || null,
      priorities: parts[4] ? parts[4].split(',').filter(Boolean) : []
    };
  }

  // ============================================================
  // WIZARD NAVIGATION
  // ============================================================
  var wizard = window.wizard = {

    select: function (btn) {
      var step = parseInt(btn.getAttribute('data-step'));
      var value = btn.getAttribute('data-value');
      // Deselect siblings
      var siblings = document.querySelectorAll('[data-step="' + step + '"]');
      for (var i = 0; i < siblings.length; i++) {
        siblings[i].classList.remove('selected');
      }
      btn.classList.add('selected');

      // Save answer
      if (step === 1) state.answers.project = value;
      if (step === 3) state.answers.wood = value;
      if (step === 4) state.answers.look = value;

      // Enable next
      var nextBtn = document.getElementById('next-' + step);
      if (nextBtn) nextBtn.disabled = false;
    },

    toggle: function (btn) {
      var value = btn.getAttribute('data-value');
      btn.classList.toggle('selected');
      var ppe = state.answers.ppe;
      var idx = ppe.indexOf(value);
      if (idx === -1) {
        ppe.push(value);
      } else {
        ppe.splice(idx, 1);
      }
      // Step 2 always enabled (can proceed with nothing selected)
    },

    togglePriority: function (btn) {
      var value = btn.getAttribute('data-value');
      var priorities = state.answers.priorities;
      var idx = priorities.indexOf(value);

      if (idx !== -1) {
        // Deselect
        priorities.splice(idx, 1);
        btn.classList.remove('selected');
      } else if (priorities.length < 2) {
        // Select (max 2)
        priorities.push(value);
        btn.classList.add('selected');
      }
      // Update counter
      document.getElementById('priority-count').textContent = priorities.length;
    },

    next: function (fromStep) {
      if (fromStep === state.totalSteps) { wizard.submit(); return; }
      wizard.goToStep(fromStep + 1);
    },

    back: function (fromStep) {
      wizard.goToStep(fromStep - 1);
    },

    goToStep: function (step) {
      // Hide current step
      var current = document.querySelector('.wizard-step.active');
      if (current) current.classList.remove('active');

      // Show new step
      var next = document.getElementById('step-' + step);
      if (next) next.classList.add('active');

      state.step = step;
      wizard.updateProgress();
    },

    updateProgress: function () {
      for (var i = 1; i <= state.totalSteps; i++) {
        var el = document.getElementById('prog-' + i);
        if (!el) continue;
        el.classList.remove('active', 'completed');
        if (i < state.step) el.classList.add('completed');
        if (i === state.step) el.classList.add('active');
      }
    },

    restart: function () {
      // Reset state
      state.answers = { project: null, ppe: [], wood: null, look: null, priorities: [] };
      state.step = 1;

      // Clear URL hash
      history.replaceState(null, '', window.location.pathname);

      // Show wizard
      document.getElementById('results-view').classList.remove('active');
      document.getElementById('wizard-view').style.display = '';
      document.getElementById('wizard-progress').style.display = '';
      document.getElementById('hero-section').style.display = '';
      document.getElementById('btn-restart').classList.remove('visible');

      // Reset all option buttons
      var allBtns = document.querySelectorAll('.option-btn');
      for (var i = 0; i < allBtns.length; i++) {
        allBtns[i].classList.remove('selected');
      }

      // Reset priority counter
      document.getElementById('priority-count').textContent = '0';

      // Reset next buttons
      var nexts = ['next-1', 'next-3', 'next-4'];
      for (var j = 0; j < nexts.length; j++) {
        var nb = document.getElementById(nexts[j]);
        if (nb) nb.disabled = true;
      }

      wizard.goToStep(1);
    },

    submit: function () {
      loadData(function () {
        var results = wizard.evaluate();
        wizard.showResults(results);
        wizard.fetchAISummary(results);
      });
    },

    // ============================================================
    // DECISION TREE EVALUATION
    // ============================================================
    evaluate: function () {
      var answers = state.answers;
      var finishes = state.finishesData;
      var paths = state.pathsData;

      var hasRespirator  = answers.ppe.indexOf('respirator') !== -1;
      var hasVentilation = answers.ppe.indexOf('ventilation') !== -1;
      var hasHVLP        = answers.ppe.indexOf('hvlp') !== -1;
      var hasAirless     = answers.ppe.indexOf('airless') !== -1;
      var hasBrushes     = answers.ppe.indexOf('brushes') !== -1;
      var hasRags        = answers.ppe.indexOf('rags') !== -1;
      var hasSpray       = hasHVLP || hasAirless;

      var isOutdoor      = answers.project === 'outdoor';
      var isFoodContact  = answers.project === 'food-contact';
      var isPainted      = answers.look === 'painted' || answers.look === 'whitewash';

      // Build excluded list
      var excluded = {};

      // Hard project filters
      if (isOutdoor) {
        // Only exterior finishes
        finishes.forEach(function (f) {
          if (!f.exterior) excluded[f.id] = 'Not suitable for exterior use.';
        });
      }

      if (isFoodContact) {
        finishes.forEach(function (f) {
          if (!f.foodSafe) excluded[f.id] = 'Not food-safe.';
        });
      }

      if (isPainted) {
        finishes.forEach(function (f) {
          if (f.category !== 'paint') excluded[f.id] = 'Paint look requires a paint product.';
        });
      }

      // PPE / ventilation filters
      if (!hasRespirator && !hasVentilation) {
        // No protection at all — block high-VOC finishes
        ['oil-based-poly', 'lacquer', 'exterior-varnish'].forEach(function (id) {
          excluded[id] = 'Requires respiratory protection and dedicated ventilation — not safe without both.';
        });
      } else if (!hasVentilation) {
        ['lacquer', 'oil-based-poly'].forEach(function (id) {
          excluded[id] = 'Requires dedicated exhaust ventilation.';
        });
      }

      // Spray-only finish without spray equipment
      if (!hasSpray) {
        finishes.forEach(function (f) {
          if (f.sprayOnly) excluded[f.id] = 'Requires spray equipment (HVLP or airless).';
        });
      }

      // Score remaining finishes
      var scored = [];
      var priorities = answers.priorities;

      finishes.forEach(function (f) {
        if (excluded[f.id]) return;

        var score = 0;

        // Project type bonus
        var projectGuidance = paths.projectTypeGuidance[answers.project];
        if (projectGuidance && projectGuidance.priorityFinishes.indexOf(f.id) !== -1) {
          score += 3;
        }

        // Look compatibility
        if (answers.look && f.looks && f.looks.indexOf(answers.look) !== -1) {
          score += 2;
        } else if (answers.look) {
          score -= 1;
        }

        // Priority scoring
        priorities.forEach(function (p) {
          var pScores = paths.priorityScoring[p] && paths.priorityScoring[p].finishScores;
          if (pScores && pScores[f.id] !== undefined) {
            score += pScores[f.id];
          }
        });

        // Equipment fit bonus
        if (hasRags && (f.application.indexOf('rag') !== -1 || f.application.indexOf('wipe-on') !== -1)) score += 1;
        if (hasBrushes && f.application.indexOf('brush') !== -1) score += 1;
        if (hasSpray && f.sprayViable) score += 1;

        // Safety bonus — if they have full protection, oil-based finishes get a small bonus for durability
        if (hasRespirator && hasVentilation && f.ppeRequired.length > 0) score += 1;

        scored.push({ finish: f, score: score });
      });

      // Sort by score desc
      scored.sort(function (a, b) { return b.score - a.score; });

      // Safety alerts
      var alerts = [];

      // Oil rag hazard for any oil-based finish
      var topFinish = scored[0] && scored[0].finish;
      if (topFinish && (topFinish.id === 'wiping-oil' || topFinish.id === 'hard-wax-oil' ||
          topFinish.id === 'oil-based-poly' || topFinish.id === 'exterior-varnish')) {
        alerts.push({
          level: 'info',
          icon: '🔥',
          message: '<strong>Rag fire hazard:</strong> Oil-soaked rags can ignite on their own as they cure. Always spread used rags flat outdoors to dry completely, or submerge in water in a metal container before disposal. Never ball them up in the trash.'
        });
      }

      if (!hasRespirator && topFinish && topFinish.ppeRequired.indexOf('respirator') !== -1) {
        alerts.push({
          level: 'warning',
          icon: '⚠️',
          message: '<strong>Respirator required:</strong> Our top recommendation requires an organic vapor respirator for safe use. Without one, choose the water-based alternative below instead.'
        });
      }

      if (!hasVentilation && topFinish && topFinish.ventilationRequired) {
        alerts.push({
          level: 'warning',
          icon: '⚠️',
          message: '<strong>Ventilation required:</strong> This finish requires moving air out of your workspace with an exhaust fan. A window open is not sufficient. Consider the water-based alternatives if you don\'t have dedicated ventilation.'
        });
      }

      // Prep steps
      var woodSituation = paths.prepStepsByWoodSituation[answers.wood];
      var prepSteps = woodSituation ? woodSituation.steps : [];

      // Look guidance
      var lookGuidance = paths.lookGuidance[answers.look];

      return {
        scored: scored.slice(0, 3),
        alerts: alerts,
        prepSteps: prepSteps,
        prepHeadline: woodSituation ? woodSituation.headline : 'Surface Preparation',
        lookGuidance: lookGuidance,
        excluded: excluded
      };
    },

    // ============================================================
    // RENDER RESULTS
    // ============================================================
    showResults: function (results) {
      // Update URL hash
      var hash = encodeAnswers(state.answers);
      history.replaceState(null, '', hash);

      // Hide wizard, show results
      document.getElementById('wizard-view').style.display = 'none';
      document.getElementById('wizard-progress').style.display = 'none';
      document.getElementById('hero-section').style.display = 'none';
      document.getElementById('results-view').classList.add('active');
      document.getElementById('btn-restart').classList.add('visible');

      // Results headline
      var topFinish = results.scored[0] && results.scored[0].finish;
      var headline = topFinish ? 'We recommend: ' + topFinish.name : 'Your Finish Recommendation';
      document.getElementById('results-headline').textContent = headline;

      // Safety alerts
      var alertsEl = document.getElementById('safety-alerts');
      alertsEl.innerHTML = '';
      results.alerts.forEach(function (alert) {
        var div = document.createElement('div');
        div.className = 'safety-alert ' + alert.level;
        div.innerHTML = '<span class="alert-icon">' + alert.icon + '</span>' +
          '<div class="alert-text">' + alert.message + '</div>';
        alertsEl.appendChild(div);
      });

      // Finish cards
      var cardsEl = document.getElementById('finish-cards');
      cardsEl.innerHTML = '';
      results.scored.forEach(function (item, idx) {
        var f = item.finish;
        var isPrimary = idx === 0;
        var card = document.createElement('div');
        card.className = 'finish-card' + (isPrimary ? ' primary' : '');

        var badge = isPrimary
          ? '<span class="finish-badge best">Best Match</span>'
          : '<span class="finish-badge alt">Alternative</span>';

        var ratingsHTML = [
          { label: 'Durability', val: f.durability },
          { label: 'Ease', val: f.easeOfApplication },
          { label: 'Drying Speed', val: f.dryingSpeed }
        ].map(function (r) {
          var dots = '';
          for (var i = 1; i <= 5; i++) {
            dots += '<div class="rating-dot' + (i <= r.val ? ' filled' : '') + '"></div>';
          }
          return '<div class="rating-item"><span class="rating-label">' + r.label + '</span><div class="rating-dots">' + dots + '</div></div>';
        }).join('');

        var brandsHTML = f.brands && f.brands.length
          ? '<div class="brands-row">' + f.brands.map(function (b) {
              return '<span class="brand-tag">' + b + '</span>';
            }).join('') + '</div>'
          : '';

        card.innerHTML =
          '<div class="finish-card-header">' +
            '<span class="finish-card-title">' + f.name + '</span>' +
            badge +
          '</div>' +
          '<div class="finish-ratings">' + ratingsHTML + '</div>' +
          '<p class="finish-summary">' + f.plainSummary + '</p>' +
          (f.safetyNotes ? '<p class="finish-summary" style="color:var(--text-secondary); font-size:0.82rem;">⚠ ' + f.safetyNotes + '</p>' : '') +
          brandsHTML +
          '<div style="margin-top:0.85rem;"><a href="/finishes/' + f.id + '/" style="font-family:\'Josefin Sans\',sans-serif;font-weight:700;font-size:0.72rem;letter-spacing:0.08em;text-transform:uppercase;color:var(--amber);">Full Guide →</a></div>';

        cardsEl.appendChild(card);
      });

      // Prep steps
      var prepEl = document.getElementById('prep-steps');
      prepEl.innerHTML = '';
      results.prepSteps.forEach(function (step) {
        var li = document.createElement('li');
        li.innerHTML = '<span class="step-text">' + step + '</span>';
        prepEl.appendChild(li);
      });

      // Application steps (top finish)
      if (topFinish && topFinish.applicationSteps) {
        document.getElementById('application-label').textContent = '— for ' + topFinish.name;
        var appEl = document.getElementById('application-steps');
        appEl.innerHTML = '';
        topFinish.applicationSteps.forEach(function (step) {
          var li = document.createElement('li');
          li.innerHTML = '<span class="step-text">' + step + '</span>';
          appEl.appendChild(li);
        });
      }

      // Common mistakes (top finish)
      if (topFinish && topFinish.commonMistakes) {
        var mistakesEl = document.getElementById('mistakes-list');
        mistakesEl.innerHTML = '';
        topFinish.commonMistakes.forEach(function (mistake) {
          var li = document.createElement('li');
          li.textContent = mistake;
          mistakesEl.appendChild(li);
        });
      }

      // Look guidance note (inject into AI summary while loading)
      if (results.lookGuidance) {
        var lookNote = results.lookGuidance.description + ' ' + results.lookGuidance.recommendations;
        if (results.lookGuidance.avoidNote) {
          lookNote += ' ' + results.lookGuidance.avoidNote;
        }
        // Will be overwritten by AI response
        document.getElementById('ai-summary').dataset.lookNote = lookNote;
      }

      // Scroll to top
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },

    // ============================================================
    // AI SUMMARY (Cloudflare Worker)
    // ============================================================
    fetchAISummary: function (results) {
      var summaryEl = document.getElementById('ai-summary');
      summaryEl.textContent = 'Generating your personalized guidance…';
      summaryEl.classList.add('loading');

      var topFinish = results.scored[0] && results.scored[0].finish;
      var altFinish = results.scored[1] && results.scored[1].finish;

      var payload = {
        project: state.answers.project,
        ppe: state.answers.ppe,
        wood: state.answers.wood,
        look: state.answers.look,
        priorities: state.answers.priorities,
        topFinish: topFinish ? topFinish.name : null,
        altFinish: altFinish ? altFinish.name : null,
        hasRespirator: state.answers.ppe.indexOf('respirator') !== -1,
        hasVentilation: state.answers.ppe.indexOf('ventilation') !== -1,
        hasSpray: state.answers.ppe.indexOf('hvlp') !== -1 || state.answers.ppe.indexOf('airless') !== -1
      };

      fetch('/api/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      .then(function (r) {
        if (!r.ok) throw new Error('AI summary request failed');
        return r.json();
      })
      .then(function (data) {
        summaryEl.textContent = data.summary || summaryEl.dataset.lookNote || '';
        summaryEl.classList.remove('loading');
      })
      .catch(function () {
        // Fallback to static summary
        var fallback = topFinish
          ? 'Based on your project and setup, ' + topFinish.name + ' is our top recommendation. ' +
            (summaryEl.dataset.lookNote || topFinish.plainSummary)
          : 'Based on your answers, see the recommendations below.';
        summaryEl.textContent = fallback;
        summaryEl.classList.remove('loading');
      });
    },

    // ============================================================
    // ACTIONS
    // ============================================================
    printResults: function () {
      window.print();
    },

    copyLink: function () {
      var hash = encodeAnswers(state.answers);
      var url = window.location.origin + window.location.pathname + hash;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () {
          wizard.showCopyFeedback();
        });
      } else {
        // Fallback
        var ta = document.createElement('textarea');
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        wizard.showCopyFeedback();
      }
    },

    showCopyFeedback: function () {
      var el = document.getElementById('copy-feedback');
      el.classList.add('show');
      setTimeout(function () { el.classList.remove('show'); }, 2500);
    }
  };

  // ============================================================
  // TOOLTIP SYSTEM (event delegation)
  // ============================================================
  var tooltip = document.getElementById('tooltip');

  document.addEventListener('mouseover', function (e) {
    var el = e.target.closest('[data-tip]');
    if (el) {
      tooltip.textContent = el.getAttribute('data-tip');
      tooltip.style.opacity = '1';
    }
  });

  document.addEventListener('mouseout', function (e) {
    if (e.target.closest('[data-tip]')) {
      tooltip.style.opacity = '0';
    }
  });

  document.addEventListener('mousemove', function (e) {
    tooltip.style.left = Math.min(e.clientX + 14, window.innerWidth - 300) + 'px';
    tooltip.style.top  = (e.clientY + 14) + 'px';
  });

  // ============================================================
  // INIT — check for URL hash on load
  // ============================================================
  function init() {
    var hash = window.location.hash;
    if (hash && hash.indexOf('#q=') === 0) {
      var decoded = decodeHash(hash);
      if (decoded && decoded.project) {
        state.answers = decoded;
        loadData(function () {
          var results = wizard.evaluate();
          wizard.showResults(results);
          wizard.fetchAISummary(results);
        });
        return;
      }
    }
    // Normal load — nothing to restore
  }

  // Run after DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
