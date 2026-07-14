/**
 * WoodFinish.org — Cloudflare Worker: AI Summary Endpoint
 *
 * Route: POST /api/summary
 * Accepts wizard answers, calls Workers AI, returns a plain-language
 * summary tailored to the user's specific situation.
 *
 * Deploy as a Cloudflare Worker bound to your woodfinish.org Pages project.
 * Requires AI binding: add `[ai]` binding named "AI" in wrangler.toml.
 *
 * wrangler.toml example:
 *   name = "woodfinish-ai"
 *   compatibility_date = "2024-01-01"
 *   [ai]
 *   binding = "AI"
 */

const ALLOWED_ORIGINS = [
  'https://woodfinish.org',
  'https://www.woodfinish.org',
  'http://localhost:3000',  // local dev
  'http://127.0.0.1:5500'  // VS Code Live Server
];

const PROJECT_LABELS = {
  'furniture':     'indoor furniture',
  'crafts':        'small objects or crafts',
  'outdoor':       'an outdoor/exterior project',
  'food-contact':  'a food-contact surface (cutting board, bowl, or utensil)',
  'floors':        'floors or decking',
  'art-decorative':'an art or decorative piece'
};

const LOOK_LABELS = {
  'natural':     'a natural, clear finish that shows the wood as-is',
  'enhance':     'a finish that enhances and deepens the grain',
  'color-stain': 'adding color with stain or dye',
  'painted':     'a painted, opaque finish',
  'whitewash':   'a whitewashed or pickled look',
  'gloss':       'a high-gloss finish',
  'matte':       'a matte, flat finish'
};

const PRIORITY_LABELS = {
  'durability':    'durability and protection',
  'ease':          'ease of application',
  'fast-drying':   'fast drying time',
  'food-safe':     'food safety',
  'reversibility': 'reversibility (ability to strip and refinish)',
  'budget':        'staying within a tight budget'
};

const PPE_LABELS = {
  'respirator':   'a respirator',
  'ventilation':  'an exhaust fan for ventilation',
  'hvlp':         'an HVLP spray gun',
  'airless':      'an airless sprayer',
  'brushes':      'brushes and foam applicators',
  'rags':         'lint-free rags for wipe-on application'
};

function buildPrompt(data) {
  var projectLabel = PROJECT_LABELS[data.project] || data.project;
  var lookLabel = LOOK_LABELS[data.look] || data.look;

  var ppeList = (data.ppe || []).map(function (p) {
    return PPE_LABELS[p] || p;
  });
  var ppeText = ppeList.length > 0
    ? ppeList.join(', ')
    : 'no spray equipment or protective gear yet';

  var priorityList = (data.priorities || []).map(function (p) {
    return PRIORITY_LABELS[p] || p;
  });
  var priorityText = priorityList.length > 0
    ? priorityList.join(' and ')
    : 'no specific priority';

  var woodLabels = {
    'raw':               'raw, unfinished wood',
    'previously-finished': 'wood that was previously finished and needs refinishing',
    'has-stain':         'wood that already has stain applied and needs a topcoat',
    'unknown-salvage':   'unknown or salvage wood of uncertain history'
  };
  var woodLabel = woodLabels[data.wood] || data.wood;

  var topFinish = data.topFinish || 'an appropriate finish';
  var altFinish = data.altFinish || null;

  var safetyNote = '';
  if (!data.hasRespirator && !data.hasVentilation) {
    safetyNote = ' They have no respiratory protection or dedicated ventilation, so recommend only water-based or very low-VOC finishes and emphasize safety.';
  } else if (!data.hasVentilation) {
    safetyNote = ' They have no exhaust fan ventilation — avoid recommending solvent-heavy finishes as the primary option.';
  }

  return [
    'You are an expert woodfinishing advisor writing for beginner woodworkers.',
    'Write a 3–4 sentence plain-language summary for someone with the following situation:',
    '',
    '- Project: ' + projectLabel,
    '- Wood situation: ' + woodLabel,
    '- Desired look: ' + lookLabel,
    '- Tools and PPE available: ' + ppeText,
    '- What matters most: ' + priorityText,
    '- Top recommended finish: ' + topFinish,
    altFinish ? '- Alternative finish: ' + altFinish : '',
    '',
    'Your summary should:',
    '1. Confirm why ' + topFinish + ' is the right choice for their specific situation.',
    '2. Mention one key thing to watch out for given their setup.',
    altFinish ? '3. Briefly note when ' + altFinish + ' might be the better pick.' : '3. Give one practical tip to get the best result.',
    '4. Be direct, confident, and jargon-free — like advice from an experienced woodworker, not a product manual.',
    safetyNote,
    '',
    'Do not use bullet points. Write in plain prose. 3–4 sentences maximum.'
  ].filter(Boolean).join('\n');
}

export default {
  async fetch(request, env) {
    var url = new URL(request.url);

    // CORS preflight
    var origin = request.headers.get('Origin') || '';
    var corsHeaders = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.indexOf(origin) !== -1 ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Only handle POST /api/summary
    if (request.method !== 'POST' || url.pathname !== '/api/summary') {
      return new Response('Not found', { status: 404, headers: corsHeaders });
    }

    var data;
    try {
      data = await request.json();
    } catch (e) {
      return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Validate required fields
    if (!data.project || !data.look) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    var prompt = buildPrompt(data);

    try {
      var aiResponse = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
        messages: [
          {
            role: 'system',
            content: 'You are a helpful expert woodfinishing advisor. You give direct, practical advice to beginners. You do not use jargon without explanation. You never recommend finishes that require safety equipment the user does not have.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        max_tokens: 300,
        temperature: 0.6
      });

      var summary = aiResponse && aiResponse.response
        ? aiResponse.response.trim()
        : null;

      if (!summary) throw new Error('Empty AI response');

      return new Response(JSON.stringify({ summary: summary }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });

    } catch (err) {
      var errMsg = err && err.message ? err.message : String(err);
      console.error('AI error:', errMsg);
      var fallback = data.topFinish
        ? data.topFinish + ' is a strong choice for your ' + (PROJECT_LABELS[data.project] || 'project') + '. Follow the preparation steps carefully — surface prep is where most finishing problems start. Apply thin coats, give each one time to dry, and sand lightly between them for the best result.'
        : 'Follow the preparation and application steps below for the best result. Surface prep is where most finishing problems start — take your time there.';
      return new Response(JSON.stringify({ summary: fallback }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
  }
};
