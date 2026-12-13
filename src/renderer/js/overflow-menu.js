// ==================== KNOPFLEISTE: WAS NICHT PASST, STEHT IM ⋯ ====================
//
// Wird die Leiste zu schmal, verschwinden ihre Knöpfe von hinten her im Menü „⋯“ – der Knopf rechts daneben
// (z. B. Vorschau zuklappen) bleibt dadurch immer erreichbar. Die Knöpfe bleiben im DOM, das Menü löst sie aus.

const OFF = 'nb-overflowed';

/** Menüeinträge eines ausgeblendeten Elements: es selbst oder (Umschalter) seine Knöpfe. */
function buttonsOf(el) {
  return el.matches('button, a') ? [el] : [...el.querySelectorAll('button, a')];
}

/**
 * `head`: die ganze Leiste (ihre Breite zählt), `actions`: der Behälter der Knöpfe darin.
 * Der Knopf „⋯“ kommt gleich hinter `actions`; gerechnet wird bei jeder Änderung von Breite oder Inhalt.
 */
export function overflowMenu(head, actions) {
  if (!head || !actions) return;
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'nb-fold-btn nb-more-btn';
  more.textContent = '⋯';
  more.title = 'Weitere Aktionen';
  more.setAttribute('aria-label', 'Weitere Aktionen');
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.hidden = true;
  actions.after(more);

  let menu = null;
  const close = () => {
    if (!menu) return;
    menu.remove();
    menu = null;
    more.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
  };
  const outside = (e) => { if (!menu?.contains(e.target) && !more.contains(e.target)) close(); };

  const fit = () => {
    close();
    const items = [...actions.children];
    items.forEach((el) => el.classList.remove(OFF));
    more.hidden = true;
    if (!head.clientWidth || getComputedStyle(actions).display === 'none') return; // zugeklappt oder unsichtbar
    const last = head.lastElementChild;
    const limit = head.getBoundingClientRect().right - parseFloat(getComputedStyle(head).paddingRight) + 1;
    const tooWide = () => last.getBoundingClientRect().right > limit;
    if (!tooWide()) return;
    more.hidden = false;
    for (let i = items.length - 1; i >= 0 && tooWide(); i--) items[i].classList.add(OFF);
  };

  more.addEventListener('click', () => {
    if (menu) { close(); return; }
    menu = document.createElement('div');
    menu.className = 'nb-menu';
    menu.setAttribute('role', 'menu');
    for (const src of [...actions.children].filter((el) => el.classList.contains(OFF)).flatMap(buttonsOf)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nb-menu-item';
      b.setAttribute('role', 'menuitem');
      b.append(...[...src.childNodes].map((n) => n.cloneNode(true)));
      if (src.getAttribute('aria-pressed') === 'true') b.append(' ✓');
      b.title = src.title;
      b.disabled = !!src.disabled;
      b.addEventListener('click', () => { close(); src.click(); });
      menu.appendChild(b);
    }
    document.body.appendChild(menu);
    const a = more.getBoundingClientRect();
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(a.right - r.width, window.innerWidth - r.width - 8))}px`;
    menu.style.top = `${a.bottom + 4 + r.height > window.innerHeight - 8 ? Math.max(8, a.top - r.height - 4) : a.bottom + 4}px`;
    more.setAttribute('aria-expanded', 'true');
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); more.focus(); } });
    menu.querySelector('button')?.focus();
    document.addEventListener('pointerdown', outside, true);
  });

  new ResizeObserver(fit).observe(head);
  // Andere Knöpfe oder Beschriftungen (auch Emoji → Symbol, iconize.js); die eigenen Klassen zählen nicht.
  new MutationObserver(fit).observe(actions, { childList: true, subtree: true, characterData: true });
  fit();
}
