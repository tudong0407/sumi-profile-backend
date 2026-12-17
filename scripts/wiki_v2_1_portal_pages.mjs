export function buildSharedHeader({ active = 'codex', base = '.' } = {}) {
  const navItems = [
    { key: 'codex', label: 'Từ Điển Codex', href: `${base}/` },
    { key: 'meta', label: 'Meta Ver 3.0', href: `${base}/meta/` },
    { key: 'guides', label: 'Cẩm Nang', href: `${base}/guides/` },
    { key: 'glossary', label: 'Thuật Ngữ', href: `${base}/glossary/` },
    { key: 'commands', label: 'Danh Bạ Lệnh', href: `${base}/commands/` },
    { key: 'quanli', label: 'Phố /quanli', href: `${base}/quanli/` },
    { key: 'cauca', label: 'Ngư Phổ /cauca', href: `${base}/cauca/` },
    { key: 'me', label: 'Tiên Phủ (/me)', href: `${base}/me/` },
  ];
  const linksHtml = navItems
    .map((n) => `<a class="nav-link${n.key === active ? ' active' : ''}" href="${n.href}">${n.label}</a>`)
    .join('\n        ');

  return `<header class="site-header">
    <div class="header-inner">
      <a class="brand" href="${base}/">
        <span class="brand-crest" id="brand-crest-slot" aria-hidden="true"></span>
        <span class="brand-text">
          <strong>SuMi Codex</strong>
          <small>Ver 3.0 Portal</small>
        </span>
      </a>
      <nav class="main-nav" aria-label="Điều hướng chính">
        ${linksHtml}
      </nav>
      <div class="header-actions">
        <div id="wiki-auth-slot" class="wiki-auth-slot"></div>
        <button type="button" id="fx-toggle-btn" class="btn-ghost btn-sm" aria-pressed="true" title="Bật/tắt dải sáng theo chuột">
          <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>
          <span class="hide-xs">Ánh sáng chuột</span>
        </button>
        <button type="button" id="quick-search-btn" class="btn-ghost btn-sm" title="Tìm nhanh (Ctrl+K)">
          <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <span class="hide-xs">Tìm nhanh</span>
          <kbd class="kbd hide-sm">Ctrl+K</kbd>
        </button>
      </div>
    </div>
  </header>`;
}

export function buildGuidesHtml(cssHash, jsHash, dataHash, opts = {}) {
  const faqCount = Number(opts.faqCount || 92);
  const itemCount = Number(opts.itemGuideCount || 77);
  const cmdCount = Number(opts.commandCount || 75);
  const guideCount = Number(opts.guideCount || 16);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Cẩm Nang, ${faqCount} FAQ &amp; ${itemCount} HDSD Đồ — SuMi Wiki Ver 3.0</title>
  <meta name="description" content="Cẩm nang tu tiên SuMi Ver 3.0 với Tìm Kiếm Thông Minh 1–2 chữ: ${faqCount} Hỏi Đáp FAQ, ${itemCount} HDSD Đồ &amp; Tiền Tệ, ${cmdCount} Lệnh Discord (/truytinh, /batdiep, /thuongdoan, /tulong, /chinhdo), Lộ Trình 4 Giai Đoạn và Nhật Ký /updates.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="guides">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>
  ${buildSharedHeader({ active: 'guides', base: '..' })}
  <main class="wrap portal-main">
    <section class="hero-strip">
      <div class="hero-copy">
        <h1>Cẩm Nang Tu Tiên, Hỏi Đáp FAQ &amp; HDSD Đồ</h1>
        <p>Tìm Kiếm Thông Minh 1–2 chữ tức thì trên ${faqCount} Hỏi Đáp FAQ, ${itemCount} Hướng Dẫn Sử Dụng Đồ &amp; Tiền Tệ, ${cmdCount} Lệnh Discord, ${guideCount} Cẩm Nang Lộ Trình và Nhật Ký /updates (Ver 3.0).</p>
      </div>
    </section>
    <section class="guides-search-hub" aria-label="Tìm kiếm thông minh cẩm nang">
      <div class="guides-search-shell">
        <svg class="ic guides-search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="guides-smart-search" class="guides-search-input" type="search" autocomplete="off" aria-label="Tìm nhanh FAQ, HDSD đồ, lệnh và lộ trình" placeholder="Gõ 1–2 chữ: ước nguyện, thiên thần, nâng cần, hn, hồng mông, thương mại, thẻ reset, nổ lò...">
        <button type="button" id="guides-search-clear" class="btn-ghost btn-sm hidden" aria-label="Xóa từ khóa tìm kiếm">Xóa</button>
        <kbd class="kbd hide-xs">Ctrl+K</kbd>
      </div>
      <div id="guides-starter-chips" class="starter-chips" aria-label="Từ khóa tìm nhanh">
        <button type="button" class="starter-chip" data-q="ước nguyện">ước nguyện</button>
        <button type="button" class="starter-chip" data-q="thiên thần">thiên thần</button>
        <button type="button" class="starter-chip" data-q="nâng cần">nâng cần</button>
        <button type="button" class="starter-chip" data-q="hồn nguyên">hồn nguyên</button>
        <button type="button" class="starter-chip" data-q="hồng mông">hồng mông</button>
        <button type="button" class="starter-chip" data-q="thương mại">thương mại</button>
        <button type="button" class="starter-chip" data-q="nuôi cá">nuôi cá</button>
        <button type="button" class="starter-chip" data-q="chết cá">chết cá</button>
        <button type="button" class="starter-chip" data-q="thẻ reset">thẻ reset</button>
        <button type="button" class="starter-chip" data-q="nổ lò">nổ lò</button>
      </div>
      <div id="guides-search-meta" class="guides-search-meta" role="status" aria-live="polite"></div>
    </section>
    <div id="guides-tabs" class="guides-tabs" role="tablist" aria-label="Chuyển mục cẩm nang">
      <button type="button" class="guides-tab active" role="tab" aria-selected="true" data-gtab="all">Tất Cả</button>
      <button type="button" class="guides-tab" role="tab" aria-selected="false" data-gtab="faq">Hỏi Đáp FAQ <span class="tab-badge" id="badge-gtab-faq">${faqCount}</span></button>
      <button type="button" class="guides-tab" role="tab" aria-selected="false" data-gtab="items">HDSD Đồ &amp; Tiền Tệ <span class="tab-badge" id="badge-gtab-items">${itemCount}</span></button>
      <button type="button" class="guides-tab" role="tab" aria-selected="false" data-gtab="roadmap">Cẩm Nang Lộ Trình <span class="tab-badge" id="badge-gtab-roadmap">${guideCount}</span></button>
      <button type="button" class="guides-tab" role="tab" aria-selected="false" data-gtab="updates">Nhật Ký (/updates)</button>
    </div>
    <div id="guides-root" class="portal-stack"><div class="portal-loading">Đang tải dữ liệu cẩm nang...</div></div>
    <section class="portal-section" id="changelogs">
      <h2>Nhật Ký Cập Nhật (/updates)</h2>
      <div id="changelogs-root" class="portal-stack"></div>
    </section>
  </main>
  <div id="hd-zoom-modal" class="zoom-backdrop hidden" role="dialog" aria-modal="true" aria-label="Xem ảnh HD gốc">
    <div class="zoom-card">
      <div class="zoom-head">
        <span id="zoom-title">Ảnh Độ Nét Cao</span>
        <button type="button" id="zoom-close" class="btn-ghost btn-sm">Đóng (Esc)</button>
      </div>
      <img id="zoom-img" alt="Chân dung HD">
    </div>
  </div>
  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="../app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}

export function buildGlossaryHtml(cssHash, jsHash, dataHash) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Thuật Ngữ &amp; Cơ Chế Chiến Đấu — SuMi Wiki Ver 3.0</title>
  <meta name="description" content="Từ điển thuật ngữ và cơ chế chiến đấu SuMi Ver 3.0: Huyết Tộc Vampire &amp; Luật 6-Cứu-Cực, Vạn Giới Chinh Đồ 3.0A/3.0B Tiền Đồn, Giáp Hyperbolic, Xuyên Giáp 72% nhân giảm dần, Xuyên Khiên 65%, 4 loại Sát Thương, Thiên Thần Vạn Tương 1.14x, Ngũ Hành &amp; Đạo Áp.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="glossary">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>
  ${buildSharedHeader({ active: 'glossary', base: '..' })}
  <main class="wrap portal-main">
    <section class="hero-strip">
      <div class="hero-copy">
        <h1>Từ Điển Thuật Ngữ &amp; Cơ Chế Chiến Đấu</h1>
        <p>Tra cứu Giáp Hyperbolic, 4 loại Sát Thương, Khiên Chuyên Biệt, Ngũ Hành &amp; Tứ Đại Dị Tố, Thanh Tẩy, Đạo Áp và Quy Tắc Hồn Nguyên.</p>
      </div>
    </section>
    <section class="portal-section">
      <h2>Sơ Đồ Tương Khắc Ngũ Hành &amp; Tứ Đại Dị Tố</h2>
      <div class="svg-chart-wrap">
        <svg viewBox="0 0 640 220" class="element-svg" role="img" aria-label="Sơ đồ Ngũ Hành và Tứ Đại Dị Tố">
          <defs>
            <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,1 L9,5 L0,9 z" fill="#f472b6"/>
            </marker>
          </defs>
          <g font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700" text-anchor="middle">
            <circle cx="170" cy="40" r="24" fill="#1e293b" stroke="#fbbf24" stroke-width="2"/><text x="170" y="45" fill="#fde68a">Kim</text>
            <circle cx="265" cy="95" r="24" fill="#1e293b" stroke="#34d399" stroke-width="2"/><text x="265" y="100" fill="#a7f3d0">Mộc</text>
            <circle cx="225" cy="180" r="24" fill="#1e293b" stroke="#a16207" stroke-width="2"/><text x="225" y="185" fill="#fde047">Thổ</text>
            <circle cx="115" cy="180" r="24" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/><text x="115" y="185" fill="#bae6fd">Thủy</text>
            <circle cx="75" cy="95" r="24" fill="#1e293b" stroke="#fb7185" stroke-width="2"/><text x="75" y="100" fill="#fecdd3">Hỏa</text>
            <line x1="192" y1="53" x2="241" y2="81" stroke="#f472b6" stroke-width="2" marker-end="url(#arr)"/>
            <line x1="255" y1="118" x2="235" y2="155" stroke="#f472b6" stroke-width="2" marker-end="url(#arr)"/>
            <line x1="200" y1="180" x2="142" y2="180" stroke="#f472b6" stroke-width="2" marker-end="url(#arr)"/>
            <line x1="104" y1="157" x2="85" y2="120" stroke="#f472b6" stroke-width="2" marker-end="url(#arr)"/>
            <line x1="97" y1="81" x2="145" y2="53" stroke="#f472b6" stroke-width="2" marker-end="url(#arr)"/>
            <rect x="358" y="30" width="128" height="48" rx="10" fill="#1e293b" stroke="#a855f7" stroke-width="2"/><text x="422" y="51" font-size="12" fill="#e9d5ff">Hỗn Độn</text><text x="422" y="67" font-size="11" fill="#c084fc">/ Hư Không</text>
            <rect x="500" y="32" width="110" height="44" rx="10" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/><text x="555" y="59" fill="#bae6fd">Lôi</text>
            <rect x="370" y="128" width="110" height="44" rx="10" fill="#1e293b" stroke="#fde047" stroke-width="2"/><text x="425" y="155" fill="#fef08a">Quang</text>
            <rect x="500" y="128" width="110" height="44" rx="10" fill="#1e293b" stroke="#f43f5e" stroke-width="2"/><text x="555" y="155" fill="#fecdd3">Ám</text>
            <line x1="482" y1="150" x2="498" y2="150" stroke="#f472b6" stroke-width="2"/>
          </g>
        </svg>
      </div>
      <div id="elements-root" class="portal-grid grid-cols-3"></div>
    </section>
    <section class="portal-section">
      <div class="portal-toolbar">
        <input id="glossary-search" class="portal-input" type="search" placeholder="Tìm thuật ngữ (ví dụ: Giáp, Khiên, Hồn Nguyên, Thanh Tẩy, Đạo Áp)...">
      </div>
      <div id="glossary-root" class="portal-grid grid-cols-4"></div>
    </section>
  </main>
  <div id="hd-zoom-modal" class="zoom-backdrop hidden" role="dialog" aria-modal="true" aria-label="Xem ảnh HD gốc">
    <div class="zoom-card">
      <div class="zoom-head">
        <span id="zoom-title">Ảnh Độ Nét Cao</span>
        <button type="button" id="zoom-close" class="btn-ghost btn-sm">Đóng (Esc)</button>
      </div>
      <img id="zoom-img" alt="Chân dung HD">
    </div>
  </div>
  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="../app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}

export function buildCommandsHtml(cssHash, jsHash, dataHash, opts = {}) {
  const cmdCount = Number(opts.commandCount || 75);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Danh Bạ ${cmdCount} Lệnh Discord — SuMi Wiki Ver 3.0</title>
  <meta name="description" content="Danh bạ ${cmdCount} lệnh Discord chính thức của SuMi Ver 3.0 (gồm /truytinh, /batdiep, /thuongdoan, /tulong, /chinhdo, /uocnguyen, /dongphu, /thutrieu và trợ lý @Nhiễm Nhiễm AI) kèm Cách Chơi Nhanh 2–3 bước, thông số KPI, tham số, nút tương tác và lưu ý chi tiết.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="commands">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>
  ${buildSharedHeader({ active: 'commands', base: '..' })}
  <main class="wrap portal-main">
    <section class="hero-strip">
      <div class="hero-copy">
        <h1>Danh Bạ ${cmdCount} Lệnh Discord &amp; @Nhiễm Nhiễm AI</h1>
        <p>Tra cứu ${cmdCount} lệnh tiếng Việt (kèm trợ lý @Nhiễm Nhiễm AI) theo nhóm hoặc từ khóa, nhấn vào từng thẻ để mở Cách Chơi Nhanh 2–3 bước, KPI, tham số, nút bấm Discord, lưu ý và lệnh liên quan.</p>
      </div>
    </section>
    <div class="portal-toolbar">
      <input id="commands-search" class="portal-input" type="search" placeholder="Tìm lệnh (ví dụ: /tienhoa, /quanli, /testbuild, /luyendan, /autoroll)...">
      <select id="commands-group" class="portal-select"><option value="">Tất cả nhóm lệnh</option></select>
    </div>
    <div id="commands-summary" class="filter-summary"></div>
    <div id="commands-root" class="portal-grid"></div>
  </main>

  <div id="cmd-modal" class="modal-backdrop cmd-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="cmd-modal-title">
    <div class="modal-shell cmd-modal-shell">
      <div class="cmd-sheet-handle" aria-hidden="true"></div>
      <div class="modal-head">
        <div class="cmd-head-copy">
          <span id="cmd-modal-group" class="tag"></span>
          <h2 id="cmd-modal-title"></h2>
          <div id="cmd-modal-usage" class="cmd-usage-bar"></div>
        </div>
        <div class="cmd-head-actions">
          <button type="button" id="cmd-prev-btn" class="btn-ghost btn-sm" title="Lệnh trước (ArrowLeft)">Trước</button>
          <button type="button" id="cmd-next-btn" class="btn-ghost btn-sm" title="Lệnh sau (ArrowRight)">Sau</button>
          <button type="button" id="cmd-copy-btn" class="btn-ghost btn-sm">Sao chép</button>
          <button type="button" id="cmd-share-btn" class="btn-ghost btn-sm">Chia sẻ #cmd</button>
          <button type="button" id="cmd-close-btn" class="btn-ghost btn-sm" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
      </div>
      <div id="cmd-modal-body" class="cmd-modal-body"></div>
    </div>
  </div>
  <div id="hd-zoom-modal" class="zoom-backdrop hidden" role="dialog" aria-modal="true" aria-label="Xem ảnh HD gốc">
    <div class="zoom-card">
      <div class="zoom-head">
        <span id="zoom-title">Ảnh Độ Nét Cao</span>
        <button type="button" id="zoom-close" class="btn-ghost btn-sm">Đóng (Esc)</button>
      </div>
      <img id="zoom-img" alt="Chân dung HD">
    </div>
  </div>
  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="../app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}

export function buildMeHtml(cssHash, jsHash, dataHash) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Tiên Phủ Cá Nhân (/me) — SuMi Wiki Ver 3.0</title>
  <meta name="description" content="Tiên Phủ Cá Nhân (/me) — Bảng điều khiển chỉ đọc đồng bộ qua Discord OAuth2: Nông Trại, Thám Hiểm, Luyện Đan, Phố /quanli, Bộ Trang Bị, % Codex và Cố Vấn Tháp.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="me">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>
  ${buildSharedHeader({ active: 'me', base: '..' })}
  <main class="wrap portal-main" id="me-app">
    <section class="hero-strip">
      <div class="hero-copy">
        <h1>Tiên Phủ Cá Nhân (/me)</h1>
        <p>Đồng bộ chỉ đọc dữ liệu Tu Sĩ qua Discord OAuth2 — theo dõi Nông Trại, Thám Hiểm, Luyện Đan, Phố /quanli, Bộ Trang Bị, % Codex và Cố Vấn Tháp Thí Luyện.</p>
      </div>
    </section>
    <div id="me-auth-notice"></div>
    <div id="me-root" class="me-root"><div class="portal-loading">Đang kiểm tra phiên đăng nhập Discord...</div></div>
  </main>
  <div id="hd-zoom-modal" class="zoom-backdrop hidden" role="dialog" aria-modal="true" aria-label="Xem ảnh HD gốc">
    <div class="zoom-card">
      <div class="zoom-head">
        <span id="zoom-title">Ảnh Độ Nét Cao</span>
        <button type="button" id="zoom-close" class="btn-ghost btn-sm">Đóng (Esc)</button>
      </div>
      <img id="zoom-img" alt="Chân dung HD">
    </div>
  </div>
  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="../app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}
