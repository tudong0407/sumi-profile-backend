/**
 * sumi-realm/src/panels/petPermadeathModal.js
 * 2-Step Pet Permadeath Confirmation Modal & pure risk-separation helpers.
 * Strictly separates Chân Thần / Unique / Domain gear destroyed on death
 * from Signature Cứu Cực relics & Ví Bé LT preserved 100% safe.
 */

import { el, formatViNumber, humanizeItemName } from './panelDom.js?v=302';

export const PERMADEATH_CONFIRM_PHRASE = 'XÁC NHẬN SINH TỬ';

const CATEGORY_LABELS_VI = Object.freeze({
  weapon: 'Vũ Khí',
  gem: 'Ngọc Hồn',
  soul: 'Hồn Pháp',
  domain: 'Linh Vực / Thần Cảnh',
  sense: 'Thần Thức',
  realm: 'Thần Cảnh',
  relic: 'Pháp Bảo',
  signature: 'Chuyên Vũ Cứu Cực',
});

function formatCategoryVi(category) {
  const key = String(category ?? 'relic').trim().toLowerCase();
  return CATEGORY_LABELS_VI[key] || String(category || 'Pháp Bảo');
}

function normalizePhrase(raw) {
  return String(raw ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('vi-VN');
}

/**
 * Separates equipped items/domains into `[MẤT KHI CHẾT]` vs `[CỨU CỰC — AN TOÀN]`
 * alongside Ví Bé LT preservation and Auto-Retreat telemetry.
 */
export function buildPermadeathChecklist(equippedItems = [], options = {}) {
  const list = Array.isArray(equippedItems) ? equippedItems : [];
  const destroyedAtDeath = [];
  const preservedSafe = [];

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const itemId = String(
      raw.item_id ?? raw.itemId ?? raw.entity_id ?? raw.domain_id ?? raw.sense_id ?? raw.realm_id ?? raw.id ?? '',
    ).trim();
    const isUnique = Boolean(raw.is_unique ?? raw.isUnique);
    const isSignatureDomain = Boolean(
      raw.is_signature_domain === true
      || raw.isSignatureDomain === true
      || /^sig_(?:domain|sense|realm)_/i.test(itemId),
    );
    const isSignature = Boolean(
      raw.is_signature === true
      || raw.isSignature === true
      || isSignatureDomain,
    );
    const category = String(raw.category ?? raw.entity_kind ?? raw.slot ?? (isSignatureDomain ? 'domain' : 'relic')).trim();
    const rawLabel = String(raw.name ?? raw.label ?? itemId ?? 'Trang Bị').trim();
    const name = humanizeItemName(
      rawLabel,
      isSignatureDomain ? 'Huyết Vực Cứu Cực' : (isSignature ? 'Chuyên Vũ Cứu Cực' : formatCategoryVi(category)),
    );

    if (isSignature) {
      preservedSafe.push({
        item_id: itemId,
        name,
        category,
        categoryLabel: formatCategoryVi(category),
        is_unique: isUnique,
        is_signature: true,
        is_signature_domain: isSignatureDomain,
        tag: 'CỨU CỰC — AN TOÀN',
      });
    } else {
      destroyedAtDeath.push({
        item_id: itemId,
        name,
        category,
        categoryLabel: formatCategoryVi(category),
        is_unique: isUnique,
        is_signature: false,
        tag: 'MẤT KHI CHẾT',
        returnsToGachaPool: isUnique,
      });
    }
  }

  const rawWallet = Math.max(0, Math.floor(Number(options.walletLt ?? options.petWalletLt ?? 0) || 0));
  const walletLtPreserved = options.includeWallet === false ? 0 : rawWallet;
  const isPetUnique = Boolean(options.isUnique ?? options.is_unique);
  const autoRetreatPaceMin = Number(options.autoRetreatPaceMin ?? 2.05) || 2.05;
  const cavalryChaseHexes = Math.max(1, Math.round(Number(options.cavalryChaseHexes ?? 100) || 100));

  return {
    destroyedAtDeath,
    preservedSafe,
    walletLtPreserved,
    petSummary: {
      petId: options.petId ?? options.pet_id ?? null,
      petName: String(options.petName ?? options.name ?? 'Linh Thú'),
      tier: String(options.tier ?? options.rarity ?? 'Chân Thần'),
      isUnique: isPetUnique,
      returnsToGachaPool: isPetUnique,
      autoRetreatPaceMin,
      cavalryChaseHexes,
      targetName: options.targetName || (options.target ? `Ô (${options.target.q}, ${options.target.r})` : null),
      etaLabel: options.etaLabel || null,
    },
  };
}

/**
 * Validates the mandatory 2-step Pet Permadeath gate.
 * Step 1 only reviews risk; Step 2 requires explicit acknowledgement + exact Vietnamese phrase.
 */
export function validatePermadeathConfirmation({
  step = 1,
  acknowledgedRisk = false,
  typedPhrase = '',
  expectedPhrase = PERMADEATH_CONFIRM_PHRASE,
} = {}) {
  const curStep = Number(step) === 2 ? 2 : 1;
  if (curStep !== 2) {
    return {
      valid: false,
      canAdvanceToStep2: true,
      step: 1,
      acknowledgedRisk: Boolean(acknowledgedRisk === true),
      phraseMatched: false,
      reason: 'STEP_1_REVIEW_ONLY',
    };
  }

  const ack = acknowledgedRisk === true;
  const phraseMatched = normalizePhrase(typedPhrase) === normalizePhrase(expectedPhrase);
  let reason = 'CONFIRMED';
  if (!ack && !phraseMatched) reason = 'MISSING_ACK_AND_PHRASE';
  else if (!ack) reason = 'MISSING_RISK_ACK';
  else if (!phraseMatched) reason = 'PHRASE_MISMATCH';

  return {
    valid: ack && phraseMatched,
    canAdvanceToStep2: true,
    step: 2,
    acknowledgedRisk: ack,
    phraseMatched,
    reason,
  };
}

/**
 * Mounts the accessible 2-Step Pet Permadeath Confirmation Modal inside `#modalSlotPermadeath`.
 */
export function mountPetPermadeathModal(backdropEl, opts = {}) {
  if (!backdropEl) {
    return {
      open() {},
      close() {},
      isOpen() { return false; },
      destroy() {},
    };
  }

  backdropEl.setAttribute('role', 'dialog');
  backdropEl.setAttribute('aria-modal', 'true');
  backdropEl.setAttribute('aria-label', 'Khế Ước Sinh Tử Linh Thú');

  let openState = false;
  let currentStep = 1;
  let currentPet = null;
  let currentChecklist = null;
  let confirmCallback = null;
  let ackChecked = false;
  let typedValue = '';
  let lastTriggerEl = null;

  function render() {
    if (!openState || !currentPet || !currentChecklist) {
      backdropEl.hidden = true;
      backdropEl.replaceChildren();
      return;
    }

    backdropEl.hidden = false;
    const { destroyedAtDeath, preservedSafe, walletLtPreserved, petSummary } = currentChecklist;

    const closeBtn = el('button', {
      type: 'button',
      className: 'icon-btn modal-close-btn',
      ariaLabel: 'Đóng hộp thoại sinh tử',
      title: 'Đóng (Esc)',
      onClick: () => close(),
    }, el('span', { text: '×' }));

    const header = el(
      'div',
      { className: 'modal-head' },
      el(
        'div',
        { className: 'modal-head-copy' },
        el('span', { className: 'eyebrow eyebrow--cinnabar', text: `BƯỚC ${currentStep} / 2 • KHẾ ƯỚC SINH TỬ NGOÀI ĐỒ THÀNH` }),
        el('h2', { className: 'modal-title', text: `${petSummary.petName} • ${petSummary.tier}` }),
      ),
      closeBtn,
    );

    const stepPills = el(
      'div',
      { className: 'modal-step-bar tnum' },
      el('span', { className: `step-pill${currentStep === 1 ? ' is-active' : ' is-done'}`, text: '01 • Kiểm Tra Tổn Thất' }),
      el('span', { className: `step-pill${currentStep === 2 ? ' is-active' : ''}`, text: '02 • Ký Khế Ước Sinh Tử' }),
    );

    const bodyChildren = [stepPills];

    if (petSummary.targetName || petSummary.etaLabel) {
      bodyChildren.push(
        el(
          'div',
          { className: 'modal-rule-callout tnum' },
          el('strong', { text: 'Mục Tiêu Xuất Trận: ' }),
          el('span', {
            text: `${petSummary.targetName || 'Bản đồ Vạn Giới'}${petSummary.etaLabel ? ` • EST Hành Quân: ${petSummary.etaLabel}` : ''}`,
          }),
        ),
      );
    }

    if (currentStep === 1) {
      const autoRetreatBanner = el(
        'div',
        { className: 'modal-rule-callout' },
        el('strong', { text: 'Cơ Chế Auto-Retreat (≤ 25% HP): ' }),
        el(
          'span',
          {
            className: 'tnum',
            text: `Tự nhảy lùi 1 ô và rút lui tốc độ ${String(petSummary.autoRetreatPaceMin).replace('.', ',')}p/ô. Kỵ Binh địch cần truy đuổi ~${petSummary.cavalryChaseHexes} ô mới kịp nếu không bị mai phục chặn đầu.`,
          },
        ),
      );

      const destroyedRows = destroyedAtDeath.length > 0
        ? destroyedAtDeath.map((item) => el(
            'li',
            { className: 'risk-item risk-item--danger' },
            el('div', { className: 'risk-item-main' },
              el('strong', { text: item.name }),
              el('span', {
                className: 'risk-item-sub',
                text: item.returnsToGachaPool
                  ? 'Unique 1/1 — Trả về Gacha /roll khi Pet tử trận'
                  : `Loại: ${item.categoryLabel || formatCategoryVi(item.category)} • Tiêu hủy vĩnh viễn khi tử trận`,
              }),
            ),
            el('span', { className: 'status-tag status-tag--cinnabar', text: item.tag }),
          ))
        : [el('li', { className: 'risk-item risk-item--empty', text: 'Không có trang bị Chân Thần / Thần Thức ngoài luồng.' })];

      const dangerListCard = el(
        'div',
        { className: 'risk-group risk-group--danger' },
        el('div', { className: 'risk-group-head' },
          el('strong', { text: 'MẤT VĨNH VIỄN KHI TỬ TRẬN' }),
          el('span', { className: 'status-tag status-tag--cinnabar tnum', text: `${destroyedAtDeath.length + 1} MỤC` }),
        ),
        el('p', {
          className: 'risk-pet-warning',
          text: petSummary.returnsToGachaPool
            ? `Bản thể Linh Thú "${petSummary.petName}" (Unique 1/1) sẽ bị XÓA khỏi kho Linh Thú Discord và trả lại Gacha nếu tử trận ngoài Cổ Tháp Mê Cung.`
            : `Bản thể Linh Thú "${petSummary.petName}" sẽ bị XÓA VĨNH VIỄN khỏi kho Linh Thú Discord nếu chết ngoài Cổ Tháp Mê Cung.`,
        }),
        el('ul', { className: 'risk-list' }, ...destroyedRows),
      );

      const safeRows = preservedSafe.map((item) => el(
        'li',
        { className: 'risk-item risk-item--safe' },
        el('div', { className: 'risk-item-main' },
          el('strong', { text: item.name }),
          el('span', {
            className: 'risk-item-sub',
            text: item.is_signature_domain
              ? 'Huyết Vực Cứu Cực — Hoàn trả nguyên vẹn về Túi Đồ (AN TOÀN 100%)'
              : 'Chuyên Vũ Cứu Cực — Hoàn trả nguyên vẹn về Túi Đồ (AN TOÀN 100%)',
          }),
        ),
        el('span', { className: 'status-tag status-tag--jade pet-gear-chip--safe', text: item.tag }),
      ));

      safeRows.push(
        el(
          'li',
          { className: 'risk-item risk-item--safe' },
          el('div', { className: 'risk-item-main' },
            el('strong', { text: 'Ví Bé Linh Thạch' }),
            el('span', { className: 'risk-item-sub', text: 'Hoàn trả 100% (0% thuế) trực tiếp vào ví Discord' }),
          ),
          el('span', { className: 'status-tag status-tag--jade tnum', text: `${formatViNumber(walletLtPreserved)} LT` }),
        ),
      );

      const safeListCard = el(
        'div',
        { className: 'risk-group risk-group--safe' },
        el('div', { className: 'risk-group-head' },
          el('strong', { text: 'ĐƯỢC BẢO TOÀN (AN TOÀN 100%)' }),
          el('span', { className: 'status-tag status-tag--jade tnum', text: `${safeRows.length} MỤC` }),
        ),
        el('ul', { className: 'risk-list' }, ...safeRows),
      );

      bodyChildren.push(autoRetreatBanner, dangerListCard, safeListCard);
    } else {
      const checkState = validatePermadeathConfirmation({
        step: 2,
        acknowledgedRisk: ackChecked,
        typedPhrase: typedValue,
      });

      const step2Summary = el(
        'div',
        { className: 'modal-rule-callout modal-rule-callout--danger' },
        el('strong', { text: 'Cảnh Báo Lần Cuối: ' }),
        el(
          'span',
          {
            className: 'tnum',
            text: `Điều "${petSummary.petName}" ra bản đồ 900×900 có thể mất vĩnh viễn Pet + ${destroyedAtDeath.length} trang bị Chân Thần/Thần Thức. Chỉ Chuyên Vũ Cứu Cực (${preservedSafe.length}) và Ví Bé (${formatViNumber(walletLtPreserved)} LT) được bảo toàn.`,
          },
        ),
      );

      const submitBtn = el('button', {
        type: 'button',
        className: 'panel-btn panel-btn--danger',
        dataset: { action: 'permadeath-submit' },
        disabled: !checkState.valid,
        text: 'Ký Khế Ước Sinh Tử & Xuất Trận',
        onClick: () => {
          const finalCheck = validatePermadeathConfirmation({
            step: 2,
            acknowledgedRisk: ackChecked,
            typedPhrase: typedValue,
          });
          if (!finalCheck.valid) return;
          const cb = confirmCallback;
          const petSnapshot = currentPet;
          const checklistSnapshot = currentChecklist;
          close();
          if (typeof cb === 'function') {
            cb({
              pet: petSnapshot,
              checklist: checklistSnapshot,
              phrase: PERMADEATH_CONFIRM_PHRASE,
              confirmedAt: new Date().toISOString(),
            });
          }
        },
      });

      const formatPhraseHint = (chk) => {
        if (chk.valid) return { cls: 'field-hint tnum field-hint--jade', text: 'Khế ước hợp lệ — sẵn sàng điều Linh Thú xuất trận.' };
        if (typedValue.trim().length > 0 && !chk.phraseMatched) {
          return {
            cls: 'field-hint tnum field-hint--danger',
            text: `Cụm từ chưa khớp! Vui lòng gõ chính xác có dấu: "${PERMADEATH_CONFIRM_PHRASE}".`,
          };
        }
        return {
          cls: 'field-hint tnum',
          text: `Nhập chính xác "${PERMADEATH_CONFIRM_PHRASE}" và đánh dấu xác nhận.`,
        };
      };
      const initHint = formatPhraseHint(checkState);
      const phraseStatus = el('p', {
        className: initHint.cls,
        text: initHint.text,
      });

      const refreshStep2Validation = () => {
        const nextCheck = validatePermadeathConfirmation({
          step: 2,
          acknowledgedRisk: ackChecked,
          typedPhrase: typedValue,
        });
        const hint = formatPhraseHint(nextCheck);
        submitBtn.disabled = !nextCheck.valid;
        phraseStatus.className = hint.cls;
        phraseStatus.textContent = hint.text;
      };

      const ackInput = el('input', {
        type: 'checkbox',
        id: 'permadeathAckInput',
        checked: ackChecked,
        dataset: { field: 'permadeath-ack' },
        onChange: (ev) => {
          ackChecked = Boolean(ev.target.checked);
          refreshStep2Validation();
        },
      });

      const ackLabel = el(
        'label',
        { className: 'check-row', for: 'permadeathAckInput' },
        ackInput,
        el('span', {
          text: 'Tôi hiểu rõ rủi ro chết vĩnh viễn (Permadeath) ngoài Cổ Tháp Mê Cung và chịu hoàn toàn trách nhiệm khi xuất trận.',
        }),
      );

      const phraseInput = el('input', {
        type: 'text',
        id: 'permadeathPhraseInput',
        className: 'panel-input',
        value: typedValue,
        placeholder: PERMADEATH_CONFIRM_PHRASE,
        autocomplete: 'off',
        dataset: { field: 'permadeath-phrase' },
        onInput: (ev) => {
          typedValue = String(ev.target.value || '');
          refreshStep2Validation();
        },
      });

      const phraseGroup = el(
        'div',
        { className: 'field-group' },
        el('label', {
          className: 'field-label',
          for: 'permadeathPhraseInput',
          text: `Nhập cụm từ xác nhận: ${PERMADEATH_CONFIRM_PHRASE}`,
        }),
        phraseInput,
        phraseStatus,
      );

      bodyChildren.push(step2Summary, ackLabel, phraseGroup);

      const footerStep2 = el(
        'div',
        { className: 'modal-foot' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--ghost',
          dataset: { action: 'permadeath-back' },
          text: 'Quay Lại Bước 1',
          onClick: () => {
            currentStep = 1;
            render();
          },
        }),
        submitBtn,
      );

      const dialog = el(
        'div',
        { className: 'modal-dialog hairline-ring elevation-ambient' },
        header,
        el('div', { className: 'modal-body' }, ...bodyChildren),
        footerStep2,
      );
      backdropEl.replaceChildren(dialog);
      return;
    }

    const footerStep1 = el(
      'div',
      { className: 'modal-foot' },
      el('button', {
        type: 'button',
        className: 'panel-btn panel-btn--ghost',
        dataset: { action: 'permadeath-cancel' },
        text: 'Hủy Bỏ (Giữ An Toàn)',
        onClick: () => close(),
      }),
      el('button', {
        type: 'button',
        className: 'panel-btn panel-btn--gold',
        dataset: { action: 'permadeath-next' },
        text: 'Tiếp Tục Sang Bước 2 (Ký Khế Ước)',
        onClick: () => {
          currentStep = 2;
          ackChecked = false;
          typedValue = '';
          render();
          const inputEl = backdropEl.querySelector('[data-field="permadeath-ack"]');
          if (inputEl && typeof inputEl.focus === 'function') inputEl.focus();
        },
      }),
    );

    const dialog = el(
      'div',
      { className: 'modal-dialog hairline-ring elevation-ambient' },
      header,
      el('div', { className: 'modal-body' }, ...bodyChildren),
      footerStep1,
    );
    backdropEl.replaceChildren(dialog);
  }

  function open(petContext, onConfirm) {
    lastTriggerEl = typeof document !== 'undefined' ? document.activeElement : null;
    currentPet = petContext || { pet_id: 0, name: 'Linh Thú', tier: 'Chân Thần' };
    currentChecklist = buildPermadeathChecklist(currentPet.equippedItems || currentPet.items || [], {
      petId: currentPet.pet_id ?? currentPet.petId,
      petName: currentPet.name ?? currentPet.petName,
      tier: currentPet.tier ?? currentPet.rarity,
      isUnique: currentPet.is_unique ?? currentPet.isUnique,
      walletLt: currentPet.wallet_lt ?? currentPet.walletLt ?? 0,
      autoRetreatPaceMin: currentPet.autoRetreatPaceMin ?? 2.05,
      cavalryChaseHexes: currentPet.cavalryChaseHexes ?? 100,
      target: currentPet.target || null,
      targetName: currentPet.targetName || null,
      etaLabel: currentPet.etaLabel || null,
    });
    confirmCallback = onConfirm;
    currentStep = 1;
    ackChecked = false;
    typedValue = '';
    openState = true;
    render();
    const firstBtn = backdropEl.querySelector('button');
    if (firstBtn && typeof firstBtn.focus === 'function') firstBtn.focus();
    if (typeof opts.onOpenChange === 'function') opts.onOpenChange(true);
  }

  function close() {
    if (!openState) return;
    openState = false;
    currentStep = 1;
    ackChecked = false;
    typedValue = '';
    render();
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
      try {
        lastTriggerEl.focus();
      } catch {
        // Ignore detached trigger elements
      }
    }
    lastTriggerEl = null;
    if (typeof opts.onOpenChange === 'function') opts.onOpenChange(false);
  }

  const onBackdropClick = (ev) => {
    if (ev.target === backdropEl) close();
  };
  const onKeyDown = (ev) => {
    if (openState && ev.key === 'Escape') {
      ev.preventDefault?.();
      close();
    }
  };

  backdropEl.addEventListener('click', onBackdropClick);
  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', onKeyDown);
  }

  return {
    open,
    close,
    isOpen: () => openState,
    destroy() {
      backdropEl.removeEventListener('click', onBackdropClick);
      if (typeof document !== 'undefined') {
        document.removeEventListener('keydown', onKeyDown);
      }
      openState = false;
      backdropEl.hidden = true;
      backdropEl.replaceChildren();
    },
  };
}
