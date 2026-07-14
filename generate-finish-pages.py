#!/usr/bin/env python3
"""
WoodFinish.org — Finish Page Generator
Reads data/finishes.json and generates one static HTML page per finish
at /finishes/[id]/index.html, plus sitemap.xml.

Run from the project root:
    python3 generate-finish-pages.py
"""

import json
import os
import re
from datetime import date

# ============================================================
# CONFIG
# ============================================================
BASE_URL = 'https://woodfinish.org'
DATA_FILE = os.path.join('data', 'finishes.json')
OUTPUT_DIR = 'finishes'
SITEMAP_FILE = 'sitemap.xml'
TODAY = date.today().isoformat()

# ============================================================
# HELPERS
# ============================================================
def rating_dots(value, max_val=5):
    dots = ''
    for i in range(1, max_val + 1):
        filled = 'filled' if i <= value else ''
        dots += f'<div class="rating-dot {filled}"></div>'
    return f'<div class="rating-dots">{dots}</div>'

def ppe_label(key):
    labels = {
        'respirator': 'Respirator required',
        'ventilation': 'Dedicated ventilation required',
    }
    return labels.get(key, key)

def escape(text):
    if not text:
        return ''
    return (text
        .replace('&', '&amp;')
        .replace('<', '&lt;')
        .replace('>', '&gt;')
        .replace('"', '&quot;'))

def slugify(text):
    return re.sub(r'[^a-z0-9-]', '', text.lower().replace(' ', '-'))

def list_items(items, cls='step-list'):
    if not items:
        return ''
    html = f'<ul class="{cls}">'
    for item in items:
        if cls == 'step-list':
            html += f'<li><span class="step-text">{escape(item)}</span></li>'
        else:
            html += f'<li>{escape(item)}</li>'
    html += '</ul>'
    return html

def tags(items, cls='brand-tag'):
    if not items:
        return ''
    return '<div class="tags-row">' + ''.join(
        f'<span class="{cls}">{escape(item)}</span>' for item in items
    ) + '</div>'

# ============================================================
# PAGE TEMPLATE
# ============================================================
def render_page(finish, all_finishes):
    fid = finish['id']
    name = finish['name']
    short = finish.get('shortName', name)
    summary = finish.get('plainSummary', '')
    category = finish.get('category', '')

    # Safety / PPE callout
    ppe_required = finish.get('ppeRequired', [])
    safety_notes = finish.get('safetyNotes', '')

    safety_html = ''
    if ppe_required or safety_notes:
        safety_html = '<div class="safety-alert warning"><span class="alert-icon">⚠️</span><div class="alert-text">'
        if ppe_required:
            labels = [ppe_label(p) for p in ppe_required]
            safety_html += f'<strong>{" · ".join(labels)}</strong><br>'
        if safety_notes:
            safety_html += escape(safety_notes)
        safety_html += '</div></div>'

    # Ratings
    ratings = [
        ('Durability', finish.get('durability', 0)),
        ('Ease of Application', finish.get('easeOfApplication', 0)),
        ('Drying Speed', finish.get('dryingSpeed', 0)),
        ('Reversibility', finish.get('reversibility', 0)),
    ]
    ratings_html = '<div class="finish-ratings">'
    for label, val in ratings:
        ratings_html += f'''
        <div class="rating-item">
          <span class="rating-label">{label}</span>
          {rating_dots(val)}
        </div>'''
    ratings_html += '</div>'

    # Quick facts
    facts = []
    if finish.get('foodSafe'):
        facts.append('<span class="fact-tag good">✓ Food Safe</span>')
    if finish.get('exterior'):
        facts.append('<span class="fact-tag good">✓ Exterior Rated</span>')
    if finish.get('interior'):
        facts.append('<span class="fact-tag">Interior</span>')
    if finish.get('sprayOnly'):
        facts.append('<span class="fact-tag warn">Spray Equipment Required</span>')
    elif finish.get('sprayViable'):
        facts.append('<span class="fact-tag">Spray Compatible</span>')
    if finish.get('ventilationRequired'):
        facts.append('<span class="fact-tag warn">Ventilation Required</span>')
    facts_html = '<div class="fact-tags">' + ''.join(facts) + '</div>' if facts else ''

    # Application steps
    app_steps = list_items(finish.get('applicationSteps', []), 'step-list')

    # Prep notes
    prep_html = ''
    prep = finish.get('prepNotes', '')
    if prep:
        prep_html = f'<p class="content-text">{escape(prep)}</p>'

    # Common mistakes
    mistakes_html = list_items(finish.get('commonMistakes', []), 'mistakes-list')

    # Compatibility
    topcoat_over = finish.get('topcoatOver', [])
    not_compatible = finish.get('notCompatibleWith', [])
    compat_html = ''
    if topcoat_over or not_compatible:
        compat_html = '<div class="compat-grid">'
        if topcoat_over:
            compat_html += '<div class="compat-col"><div class="label">Works over</div><ul class="compat-list good">'
            for item in topcoat_over:
                compat_html += f'<li>✓ {escape(item)}</li>'
            compat_html += '</ul></div>'
        if not_compatible:
            compat_html += '<div class="compat-col"><div class="label">Not compatible with</div><ul class="compat-list bad">'
            for item in not_compatible:
                compat_html += f'<li>✗ {escape(item)}</li>'
            compat_html += '</ul></div>'
        compat_html += '</div>'

    # Brand recommendations
    brands_html = tags(finish.get('brands', []), 'brand-tag')

    # Related finishes (same category or complementary)
    related = [f for f in all_finishes
               if f['id'] != fid and f.get('category') == category][:3]
    related_html = ''
    if related:
        related_html = '<div class="related-grid">'
        for r in related:
            related_html += f'''
            <a href="/finishes/{r["id"]}/" class="related-card">
              <div class="related-name">{escape(r["name"])}</div>
              <div class="related-desc">{escape(r.get("shortName", ""))}</div>
            </a>'''
        related_html += '</div>'

    # Meta description (truncated summary)
    meta_desc = summary[:155] + '…' if len(summary) > 155 else summary

    return f'''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{escape(name)} — WoodFinish.org</title>
  <meta name="description" content="{escape(meta_desc)}">
  <meta property="og:title" content="{escape(name)} — WoodFinish.org">
  <meta property="og:description" content="{escape(meta_desc)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="{BASE_URL}/finishes/{fid}/">
  <meta property="og:image" content="{BASE_URL}/assets/og-default.png">
  <meta property="og:image:width" content="2560">
  <meta property="og:image:height" content="1440">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="{BASE_URL}/assets/og-default.png">
  <link rel="icon" href="/assets/logo.png" type="image/png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Oswald:wght@400;600;700&family=Roboto+Slab:wght@300;400&family=Josefin+Sans:wght@400;700&display=swap">
  <link rel="stylesheet" href="/css/styles.css">
  <link rel="stylesheet" href="/css/finish-page.css">
</head>
<body>

  <header>
    <a class="header-logo" href="/">
      <img src="/assets/logo.png" alt="WoodFinish.org logo">
      <span class="site-name">WoodFinish.org</span>
    </a>
    <div class="header-tagline">Finishing guidance for real woodworkers</div>
    <div class="header-actions"></div>
  </header>

  <div class="finish-hero">
    <div class="finish-hero-inner">
      <a href="/" class="back-link">← Back to Finish Finder</a>
      <span class="label">{escape(category.replace("-", " ").title())} Finish</span>
      <h1>{escape(name)}</h1>
      {facts_html}
    </div>
  </div>

  <div class="finish-page-container">

    <div class="finish-main">

      <!-- Summary -->
      <section class="finish-section">
        <div class="section-header">
          <span class="label">Overview</span>
        </div>
        <p class="content-text lead">{escape(summary)}</p>
        {ratings_html}
      </section>

      {f'<!-- Safety --><section class="finish-section">{safety_html}</section>' if safety_html else ''}

      <!-- Surface Prep -->
      <section class="finish-section">
        <div class="section-header">
          <span class="label">Surface Preparation</span>
        </div>
        {prep_html}
      </section>

      <!-- Application Steps -->
      <section class="finish-section">
        <div class="section-header">
          <span class="label">How to Apply</span>
        </div>
        {app_steps}
      </section>

      <!-- Common Mistakes -->
      <section class="finish-section">
        <div class="section-header">
          <span class="label">Common Mistakes</span>
        </div>
        {mistakes_html}
      </section>

      <!-- Compatibility -->
      {f'<section class="finish-section"><div class="section-header"><span class="label">Compatibility</span></div>{compat_html}</section>' if compat_html else ''}

    </div>

    <div class="finish-sidebar">

      <!-- Brands -->
      {f'<div class="sidebar-card"><div class="label">Recommended Brands</div>{brands_html}</div>' if brands_html else ''}

      <!-- Quick ratings -->
      <div class="sidebar-card">
        <div class="label">At a Glance</div>
        <table class="glance-table">
          <tr><td>Durability</td><td>{rating_dots(finish.get("durability",0))}</td></tr>
          <tr><td>Ease</td><td>{rating_dots(finish.get("easeOfApplication",0))}</td></tr>
          <tr><td>Drying Speed</td><td>{rating_dots(finish.get("dryingSpeed",0))}</td></tr>
          <tr><td>Reversibility</td><td>{rating_dots(finish.get("reversibility",0))}</td></tr>
        </table>
      </div>

      <!-- CTA -->
      <div class="sidebar-card cta-card">
        <div class="label">Not sure this is right?</div>
        <p>Answer 5 quick questions and get a finish recommendation tailored to your project.</p>
        <a href="/" class="btn-cta">Use the Finish Finder →</a>
      </div>

    </div>

  </div>

  {f'<div class="related-section"><div class="finish-page-container"><span class="label">Related Finishes</span>{related_html}</div></div>' if related_html else ''}

  <div id="tooltip"></div>

  <footer>
    <p>WoodFinish.org — Free finishing guidance for woodworkers. No ads, no sponsors, no agenda.</p>
    <p style="margin-top:0.5rem;">
      <a href="https://knowyourwood.org">KnowYourWood.org</a> &nbsp;·&nbsp;
      <a href="https://myshoplayout.com">MyShopLayout.com</a> &nbsp;·&nbsp;
      <a href="https://woodworkersnearme.org">WoodworkersNearMe.org</a> &nbsp;·&nbsp;
      <a href="https://dansbeedesigns.com">DansbeeDesigns.com</a>
    </p>
  </footer>

  <script>
    // Tooltip system
    var tooltip = document.getElementById('tooltip');
    document.addEventListener('mouseover', function(e) {{
      var el = e.target.closest('[data-tip]');
      if (el) {{ tooltip.textContent = el.getAttribute('data-tip'); tooltip.style.opacity = '1'; }}
    }});
    document.addEventListener('mouseout', function(e) {{
      if (e.target.closest('[data-tip]')) tooltip.style.opacity = '0';
    }});
    document.addEventListener('mousemove', function(e) {{
      tooltip.style.left = Math.min(e.clientX + 14, window.innerWidth - 300) + 'px';
      tooltip.style.top = (e.clientY + 14) + 'px';
    }});
  </script>

</body>
</html>'''

# ============================================================
# SITEMAP
# ============================================================
def generate_sitemap(finish_ids):
    urls = [f'''  <url>
    <loc>{BASE_URL}/</loc>
    <lastmod>{TODAY}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>''']
    for fid in finish_ids:
        urls.append(f'''  <url>
    <loc>{BASE_URL}/finishes/{fid}/</loc>
    <lastmod>{TODAY}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>''')
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + \
           '\n'.join(urls) + '\n</urlset>\n'

# ============================================================
# MAIN
# ============================================================
def main():
    with open(DATA_FILE, 'r', encoding='utf-8') as fh:
        finishes = json.load(fh)

    generated = []
    for finish in finishes:
        fid = finish['id']
        out_dir = os.path.join(OUTPUT_DIR, fid)
        os.makedirs(out_dir, exist_ok=True)
        out_file = os.path.join(out_dir, 'index.html')
        html = render_page(finish, finishes)
        with open(out_file, 'w', encoding='utf-8') as fh:
            fh.write(html)
        generated.append(fid)
        print(f'  ✓  {out_file}')

    # Sitemap
    sitemap = generate_sitemap(generated)
    with open(SITEMAP_FILE, 'w', encoding='utf-8') as fh:
        fh.write(sitemap)
    print(f'  ✓  {SITEMAP_FILE}')
    print(f'\nDone — {len(generated)} finish pages generated.')

if __name__ == '__main__':
    main()
