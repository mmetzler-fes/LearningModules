import { escapeHtml, escapeAttr } from '../utils.js';
import { renderDocSpecHtml, richText } from '../../lm-editor/src/doc/docspec.js';

/** Farbe einer Antwort: nach den Punkten (auch die der Lehrkraft), sonst richtig/falsch. */
function detailMark(d) {
  const max = Number(d.pts?.max), got = Number(d.pts?.earned);
  if (d.pts && max > 0 && Number.isFinite(got)) return got >= max ? 'correct' : got > 0 ? 'partial' : 'wrong';
  return d.isCorrect ? 'correct' : 'wrong';
}

/** Kurzbeschriftung der Abfragemodi in der Ergebnisliste. */
const MODE_LABELS = {
  app: '🧩 von der App gemeldet',
  quiz: '🧠 Quiz', exam: '📝 Klassenarbeit', learn: '💡 Lernen', companion: '🦉 Lernbegleitung', contest: '🏆 Quiz-Arena',
};

/** Gruppenschluessel fuer Durchlaeufe ohne Link bzw. Praefix fuer Quick-Links. */
const NO_LINK = '__none__';
const QUICK_PREFIX = 'quick::';

/** Eigene Ergebnisse (optional nur einzelne Schuljahre) als Datei speichern. */
export async function downloadResultsExport(app, years) {
  const data = await app.api.exportResults(years);
  if (!data || data.statusCode >= 400) { app.showToast('Fehler: ' + (data?.message || '?'), 'error'); return; }
  if (!data.results.length) { app.showToast('Keine Ergebnisse zum Exportieren vorhanden.', 'info'); return; }
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ergebnisse_${years?.length ? years.join('_') : 'alle'}_${new Date().toISOString().split('T')[0]}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  app.showToast(`${data.results.length} Ergebnis(se) exportiert.`, 'success');
}

/**
 * Hinweis auf die Löschregel: Welche eigenen Schuljahre sind abgelaufen und
 * wann werden sie gelöscht? Mit Export-Knopf für genau diese Jahre.
 */
export async function renderRetentionNotice(app, container) {
  if (!container) return;
  container.innerHTML = '';
  const info = await app.api.getRetention();
  if (!info || info.statusCode >= 400 || !info.years?.length || !(info.classes || info.results)) return;
  const when = new Date(info.deleteAfter);
  const past = when <= new Date();
  const box = document.createElement('div');
  box.className = 'class-notice warning';
  box.innerHTML = `
    <div><strong>🗓 Löschregel:</strong> Aufbewahrt werden ${escapeHtml(info.keepFrom)} bis ${escapeHtml(info.current)}.
      Deine Daten aus ${escapeHtml(info.years.join(', '))} (${info.classes} Klasse(n), ${info.results} Ergebnis(se))
      werden ${past ? 'in Kürze' : `am ${when.toLocaleDateString('de-DE')}`} gelöscht. Vorher exportieren, wer sie behalten will.</div>
    <button class="btn btn-secondary btn-sm">⬇️ Diese Jahre exportieren</button>`;
  box.querySelector('button').addEventListener('click', () => downloadResultsExport(app, info.years));
  container.appendChild(box);
}

// ==================== RESULTS VIEW ====================

/** Punkte deutsch: 0,5 statt 0.5, ohne überflüssige Nullen. */
const fmtPts = (n) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');

/** Dokumente, aus denen die Antworten stammen – gleiche Klassenarbeit, gleicher Schlüssel. */
const examDocsKey = (r) => [...new Set((r.details || []).map((d) => d?.inDoc).filter(Boolean))].sort().join(',');

/** Aufgabentext wie im Blatt. */
function taskText(blocks) {
  const el = document.createElement('div');
  el.className = 'result-task-text';
  el.innerHTML = renderDocSpecHtml({ content: blocks });
  return el;
}

/** Punkte und Farbe einer Aufgabe aus ihren Antworten (mehrere Teile: auf halbe Punkte abgerundet wie in scoreRun). */
function taskScore(task, answers) {
  const counted = answers.filter((d) => !d.informational && !d.appReported);
  if (!counted.length) return { state: '', icon: 'ℹ️', text: '' };
  const open = counted.filter((d) => d.pending && !d.graded);
  const withPts = counted.filter((d) => d.pts);
  const sum = (list, k) => list.reduce((s, d) => s + (Number(d.pts[k]) || 0), 0);
  const max = sum(withPts, 'max');
  let got = sum(withPts.filter((d) => !open.includes(d)), 'earned');
  // Teilen sich die Antworten genau die Punkte dieser Aufgabe, rundet scoreRun ihre Summe ab.
  if (withPts.length > 1 && task?.points && Math.abs(max - task.points) < 0.1) got = Math.floor(got * 2 + 0.05) / 2;
  const shownMax = task?.points && Math.abs(max - task.points) < 0.1 ? task.points : max;
  const text = !withPts.length ? '' : open.length === counted.length ? `offen / ${fmtPts(shownMax)} P` : `${fmtPts(got)}${open.length ? ' + offen' : ''} / ${fmtPts(shownMax)} P`;
  if (open.length) return { state: 'open', icon: '⏳', text };
  const marks = counted.map(detailMark);
  const state = marks.every((m) => m === 'correct') ? 'correct' : marks.every((m) => m === 'wrong') ? 'wrong' : 'partial';
  return { state, icon: state === 'correct' ? '✅' : state === 'wrong' ? '❌' : '◐', text };
}

export class ResultsView {
  constructor(app) {
    this.app = app;
    this._resultsStats  = document.getElementById('resultsStats');
    this._resultsList   = document.getElementById('resultsList');
    this._searchResults = document.getElementById('searchResults');
    this._filterLink    = document.getElementById('filterResultsLink');
    this._sortSelect    = document.getElementById('sortResults');
    this._btnDeleteAll  = document.getElementById('btnDeleteAllResults');
    this._btnExport     = document.getElementById('btnExportResults');

    // Welche Gruppen offen sind, ueberlebt ein refresh() - sonst klappt beim
    // Loeschen eines Durchlaufs die ganze Liste wieder zu.
    this._openGroups = new Set();
    // Aufgaben der Klassenarbeiten (examTasksOf), je Dokument.
    this._examTasks = new Map();

    this._bindEvents();
  }

  _bindEvents() {
    if (this._searchResults) this._searchResults.addEventListener('input', () => this.refresh());
    if (this._filterLink) this._filterLink.addEventListener('change', () => this.refresh());
    // Reihenfolge je Browser merken – wer lieber alphabetisch sucht, behält das.
    if (this._sortSelect) {
      try { this._sortSelect.value = localStorage.getItem('lm_results_sort') === 'alpha' ? 'alpha' : 'recent'; } catch (_) {}
      this._sortSelect.addEventListener('change', () => {
        try { localStorage.setItem('lm_results_sort', this._sortSelect.value); } catch (_) {}
        this.refresh();
      });
    }
    if (this._btnDeleteAll) {
      this._btnDeleteAll.addEventListener('click', async () => {
        if (!(await this.app.appConfirm(t('results.delete.all.confirm')))) return;
        await this.app.api.deleteAllQuizResults();
        this.app.showToast(t('results.all.deleted'), 'info');
        this.refresh();
      });
    }
    if (this._btnExport) {
      this._btnExport.addEventListener('click', () => this._exportResults());
    }
    const fileInput = document.getElementById('resultsImportFile');
    document.getElementById('btnImportResults')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) this._importResults(file);
    });
  }

  async _exportResults() {
    await downloadResultsExport(this.app);
  }

  /** Ergebnis-Datei einlesen (Export dieser oder einer anderen LearningModules-Installation). */
  async _importResults(file) {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (_) {
      this.app.showToast('Die Datei ist kein gültiges JSON.', 'error');
      return;
    }
    const res = await this.app.api.importResults(data);
    if (!res || res.statusCode >= 400) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
    this.app.showToast(`${res.imported} Ergebnis(se) eingelesen${res.skipped ? `, ${res.skipped} schon vorhanden` : ''}.`
      + (res.expired ? ` ${res.expired} davon stammen aus abgelaufenen Schuljahren – die Löschregel entfernt sie wieder.` : ''), res.expired ? 'info' : 'success');
    this.refresh();
  }

  /**
   * Füllt die Link-Auswahl aus den tatsächlich vorhandenen Ergebnissen.
   * Gelöschte Links bleiben damit auswählbar, solange ihre Ergebnisse noch
   * da sind – der Name steht ja im Ergebnis selbst.
   */
  _renderLinkOptions(results) {
    if (!this._filterLink) return;
    const keys = [...new Set(results.map((r) => this._linkKey(r)).filter((k) => k !== NO_LINK))]
      .sort((a, b) => this._linkLabel(a).localeCompare(this._linkLabel(b), 'de'));
    const current = this._filterLink.value;
    const hasWithout = results.some((r) => this._linkKey(r) === NO_LINK);

    this._filterLink.innerHTML = `
      <option value="">Alle Links</option>
      ${keys.map((k) => `<option value="${escapeAttr(k)}">${escapeHtml(this._linkLabel(k))}</option>`).join('')}
      ${hasWithout ? `<option value="${NO_LINK}">Ohne Link</option>` : ''}`;
    if ([...this._filterLink.options].some((o) => o.value === current)) this._filterLink.value = current;
  }

  async refresh() {
    renderRetentionNotice(this.app, document.getElementById('resultsNotices'));
    const results = await this.app.api.getQuizResults();
    const search = (this._searchResults ? this._searchResults.value : '').toLowerCase().trim();
    const linkFilter = this._filterLink ? this._filterLink.value : '';

    this._renderLinkOptions(results);

    let filtered = results;
    if (search) filtered = filtered.filter((r) => (r.studentName || r.username || '').toLowerCase().includes(search));
    if (linkFilter) {
      // NO_LINK fasst alles zusammen, was ohne Link entstanden ist.
      filtered = filtered.filter((r) => this._linkKey(r) === linkFilter);
    }

    const uniqueStudents = new Set(results.map((r) => r.studentName || r.username || r.id)).size;
    const avgScore = this._avg(results);

    if (this._resultsStats) {
      this._resultsStats.innerHTML = `
        <div class="stats-grid" style="margin-bottom:20px;">
          <div class="stat-card">
            <div class="stat-number">${results.length}</div>
            <div class="stat-label">Quiz-Durchläufe</div>
          </div>
          <div class="stat-card">
            <div class="stat-number">${uniqueStudents}</div>
            <div class="stat-label">Verschiedene Schüler</div>
          </div>
          <div class="stat-card">
            <div class="stat-number">${avgScore}%</div>
            <div class="stat-label">Ø Erfolgsquote</div>
          </div>
        </div>`;
    }

    this._resultsList.innerHTML = '';
    if (filtered.length === 0) {
      this._resultsList.innerHTML = '<div class="empty-state"><span class="empty-icon">📊</span><p>Noch keine Ergebnisse vorhanden.</p></div>';
      return;
    }

    // Bei einer Suche sind es wenige Treffer - die sollen gleich sichtbar
    // sein, statt dass man sich durch zugeklappte Gruppen arbeiten muss.
    this._renderGroups(filtered, { expandAll: !!search });
  }

  // ---- Gruppierte Darstellung: Link > Schüler > Durchläufe ----

  /**
   * Gruppenschluessel eines Durchlaufs. Quick-Links bekommen ein Praefix,
   * damit ein Themen-Link, der zufaellig wie ein Thema heisst, eine eigene
   * Gruppe bleibt.
   */
  _linkKey(r) {
    if (!r.linkName) return NO_LINK;
    const key = r.linkKind === 'quick' ? QUICK_PREFIX + r.linkName : r.linkName;
    // Klassenlinks derselben Freigabe sind je Klasse eine eigene Gruppe.
    return r.className ? `${key} · 🏫 ${r.className}` : key;
  }

  /** Lesbare Beschriftung zu einem Gruppenschluessel (ohne Symbol). */
  _linkLabel(key) {
    if (key === NO_LINK) return 'Ohne Link';
    return key.startsWith(QUICK_PREFIX) ? `${key.slice(QUICK_PREFIX.length)} (Quick-Link)` : key;
  }

  /** Zeitpunkt des neuesten Durchlaufs einer Gruppe (ms). */
  _latest(list) {
    return list.reduce((max, r) => Math.max(max, Date.parse(r.timestamp) || 0), 0);
  }

  /** Kurzes Datum für die kompakte Zeile: „heute 14:32“, „gestern 09:10“, sonst „07.10.26 14:32“. */
  _when(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(new Date()) - day(d)) / 86400000);
    if (diff === 0) return `heute ${time}`;
    if (diff === 1) return `gestern ${time}`;
    return `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })} ${time}`;
  }

  /** Gruppen ordnen: neueste zuerst (Vorgabe) oder alphabetisch (wie von _groupBy geliefert). */
  _order(groups) {
    if (this._sortSelect?.value === 'alpha') return groups;
    return [...groups].sort(([, a], [, b]) => this._latest(b) - this._latest(a));
  }

  /** "1 Durchlauf" statt "1 Durchläufe". */
  _runCount(n) {
    return n === 1 ? '1 Durchlauf' : `${n} Durchläufe`;
  }

  /**
   * Mittelwert der Erfolgsquote, auf ganze Prozent gerundet. Durchläufe ohne
   * bewertbare Aufgaben bleiben draussen – sie stehen mit 0 % in den Daten
   * und zögen den Schnitt sonst grundlos nach unten.
   */
  _avg(list) {
    const graded = list.filter((r) => r.totalQuestions);
    if (graded.length === 0) return 0;
    return Math.round(graded.reduce((sum, r) => sum + (r.percentage || 0), 0) / graded.length);
  }

  /**
   * Gruppiert eine Liste nach einem Schlüssel und liefert die Gruppen
   * alphabetisch sortiert. Der Platzhalter für "kein Wert" kommt ans Ende,
   * denn er ist ein Sammelbecken und keine echte Gruppe.
   */
  _groupBy(list, keyOf, emptyKey) {
    const groups = new Map();
    for (const item of list) {
      const key = keyOf(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return [...groups.entries()].sort(([a], [b]) => {
      if (a === emptyKey) return 1;
      if (b === emptyKey) return -1;
      return a.localeCompare(b, 'de');
    });
  }

  /**
   * Ein aufklappbarer Block. Der Zustand wird unter `key` gemerkt, damit ein
   * refresh() - etwa nach dem Löschen - die Ansicht nicht wieder zuklappt.
   */
  _makeGroup(key, className, summaryHtml, forceOpen) {
    const box = document.createElement('details');
    box.className = className;
    box.open = forceOpen || this._openGroups.has(key);
    const summary = document.createElement('summary');
    summary.innerHTML = summaryHtml;
    box.appendChild(summary);
    box.addEventListener('toggle', () => {
      if (box.open) this._openGroups.add(key);
      else this._openGroups.delete(key);
    });
    return box;
  }

  _renderGroups(results, { expandAll }) {
    // Nach sichtbarer Beschriftung sortieren, sonst stuenden alle Quick-Links
    // wegen ihres Praefixes gesammelt unter "q". "Ohne Link" bleibt am Ende.
    const linkGroups = this._order(this._groupBy(results, (r) => this._linkKey(r), NO_LINK)
      .sort(([a], [b]) => (a === NO_LINK) - (b === NO_LINK) || this._linkLabel(a).localeCompare(this._linkLabel(b), 'de')));
    for (const [linkName, linkResults] of linkGroups) {
      const students = this._order(this._groupBy(linkResults, (r) => r.studentName || r.username || '—', null));
      // Quick-Link: unter dem Titel des Themas, zu dem er erzeugt wurde
      const title = linkName === NO_LINK
        ? '📄 Ohne Link'
        : linkName.startsWith(QUICK_PREFIX)
          ? `📚 ${escapeHtml(linkName.slice(QUICK_PREFIX.length))} <span class="result-mode-badge">⚡ Quick-Link</span>`
          : `🔗 ${escapeHtml(linkName)}`;

      const linkBox = this._makeGroup(
        'link::' + linkName,
        'result-group result-group-link',
        `<span class="result-group-title">${title}</span>
         <span class="result-group-meta">${students.length} Schüler · ${this._runCount(linkResults.length)} · Ø ${this._avg(linkResults)}%</span>
         <span class="result-group-date" title="Neuester Durchlauf">🕒 ${this._when(this._latest(linkResults))}</span>`,
        expandAll,
      );

      for (const [studentName, runs] of students) {
        // Neueste zuerst: Der letzte Versuch ist der, nach dem gefragt wird.
        runs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        const gradedRuns = runs.filter((r) => r.totalQuestions);
        const best = gradedRuns.length > 0 ? Math.max(...gradedRuns.map((r) => r.percentage || 0)) : 0;

        const studentBox = this._makeGroup(
          `student::${linkName}::${studentName}`,
          'result-group result-group-student',
          `<span class="result-group-title">${escapeHtml(studentName)}</span>
           <span class="result-group-meta">${this._runCount(runs.length)} · Ø ${this._avg(runs)}%${runs.length > 1 ? ` · bester ${best}%` : ''}</span>
           <span class="result-group-date" title="Neuester Durchlauf">🕒 ${this._when(this._latest(runs))}</span>`,
          expandAll,
        );

        for (const r of runs) studentBox.appendChild(this._renderResultCard(r));
        linkBox.appendChild(studentBox);
      }

      this._resultsList.appendChild(linkBox);
    }
  }

  /**
   * Ein einzelner Durchlauf. Der Linkname steht jetzt in der Gruppe darüber.
   * `onDeleted`: was nach dem Löschen neu gezeichnet wird (Klassenergebnisse nutzen die Karte mit).
   */
  _renderResultCard(r, onDeleted = () => this.refresh(), onGraded = null) {
    const card = document.createElement('div');
    card.className = 'result-card';
    // Ein Durchlauf ohne bewertbare Aufgaben (nur Informationen) ist keine
    // Null, sondern keine Note. Sonst stünde da rot "0/0 (0%)".
    const nothingGraded = !r.totalQuestions;
    // Meldung einer HTML-App: je Abschnitt eine Karte, also gehört sein Name in die Kopfzeile.
    // `title`: so standen die Einträge der ersten Fassung in der Datenbank.
    const app = r.mode === 'app' ? r.details?.[0] : null;
    const appUnit = app ? app.moduleTitle || app.title || '' : '';
    const pctClass = nothingGraded ? '' : r.percentage >= 70 ? 'good' : r.percentage >= 40 ? 'medium' : 'poor';
    card.innerHTML = `
      <div class="result-card-header">
        <div class="result-card-info">
          <span class="result-topic-name">${escapeHtml(r.topicTitle || '—')}${appUnit ? ` · ${escapeHtml(appUnit)}` : ''}</span>
          <span>
            ${r.mode ? `<span class="result-mode-badge">${escapeHtml(MODE_LABELS[r.mode] || r.mode)}</span>` : ''}
            ${r.rank ? `<span class="result-mode-badge">${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : '🏅'} Platz ${r.rank}${r.playerCount ? ` von ${r.playerCount}` : ''}</span>` : ''}
            <span class="result-date">${new Date(r.timestamp).toLocaleString('de-DE')}</span>
          </span>
          ${r.systemUsername || r.ipAddress || r.pcName ? `
            <span class="result-card-origin">
              ${r.systemUsername ? `[${escapeHtml(r.systemUsername)}]` : ''}
              ${r.pcName ? `💻 ${escapeHtml(r.pcName)}` : ''}
              ${r.ipAddress ? `(${escapeHtml(r.ipAddress)})` : ''}
            </span>` : ''}
        </div>
        <div class="result-score ${pctClass}">${nothingGraded ? (app ? escapeHtml(String(app.userAnswer || 'angesehen')) : 'nur gelesen') : `${r.score}/${r.totalQuestions} (${r.percentage}%)`}</div>
        <button class="btn btn-danger btn-sm btn-delete-result" data-result-id="${r.id}">🗑</button>
      </div>
      ${r.details && r.details.length > 0 ? `
        <details class="result-details">
          <summary>Details anzeigen</summary>
          <div class="result-detail-list">
            ${r.details.map((d, di) => `
              <div class="result-detail-item ${d.informational || d.appReported ? '' : d.pending && !d.graded ? 'open' : detailMark(d)}" data-di="${di}">
                <span class="result-detail-icon">${d.appReported ? '🧩' : d.informational ? 'ℹ️' : d.pending && !d.graded ? '⏳' : d.graded ? '✍' : d.isCorrect ? '✅' : '❌'}</span>
                <div>
                  <strong>${escapeHtml(d.moduleType === 'sqlLab' ? 'SQL-Abfrage' : d.moduleType === 'codeLab' ? (d.moduleTitle || 'Programm') : d.moduleName || d.moduleTitle || d.title || '')}</strong>${d.pts && !d.informational ? `<span class="result-detail-pts">${d.pending && !d.graded ? `offen / ${fmtPts(d.pts.max)}` : `${fmtPts(d.pts.earned)} / ${fmtPts(d.pts.max)}`} P</span>` : ''}
                  ${d.moduleType === 'textAnswer' ? `<div class="ans-shown${d.answerFormat === 'code' ? ' ans-code' : ''}" data-answer="${di}"></div>`
                    : d.moduleType === 'drawingAnswer' ? (d.drawing && /^data:image\/svg\+xml;base64,/.test(String(d.drawing.src || '')) ? `<div class="ans-drawing"><img src="${escapeHtml(d.drawing.src)}" alt="Zeichnung" style="max-width:100%"></div>` : '<br><em>nichts gezeichnet</em>')
                    : d.moduleType === 'logikLab' ? `<pre class="ans-shown ans-code ans-logik">${d.moduleTitle === 'Schaltung' ? 'Abgabe' : 'Gezeichnet'}:\n${escapeHtml(String(d.userAnswer ?? ''))}\n\nRichtig:\n${escapeHtml(String(d.correctAnswer ?? ''))}</pre>`
                    : d.moduleType === 'codeLab' ? `<pre class="ans-shown ans-code">${escapeHtml(String(d.userAnswer ?? ''))}</pre>${Array.isArray(d.codeItems) && d.codeItems.length ? `<ul class="result-code-tests">${d.codeItems.map((x) => `<li class="${x.ok ? 'ok' : 'bad'}">${x.ok ? '✓' : '✗'} ${escapeHtml(String(x.label || ''))}${!x.ok && x.msg ? ` – <em>${escapeHtml(String(x.msg))}</em>` : ''}</li>`).join('')}</ul>` : ''}`
                    : d.userAnswer !== undefined ? `<br>Antwort: ${d.moduleType === 'sqlLab' ? `<code>${escapeHtml(String(d.userAnswer))}</code>` : escapeHtml(String(d.userAnswer))}` : ''}
                  ${d.comment ? `<br><span class="result-detail-comment">💬 ${escapeHtml(String(d.comment))}</span>` : ''}
                  ${d.score && !(d.graded && d.pending) ? `<br>Auswertung: ${escapeHtml(String(d.score))}` : ''}
                  ${d.correctAnswer !== undefined && d.correctAnswer !== '' && d.moduleType !== 'logikLab' ? `<br>Korrekt: ${escapeHtml(String(d.correctAnswer))}` : ''}
                </div>
              </div>`).join('')}
          </div>
        </details>` : ''}`;

    // Textantworten mit PK/FK-Markierung (lm-editor lab-core.js answerHtml, sicher escaped).
    if (r.details?.some((d) => d.moduleType === 'textAnswer')) {
      import('../../lm-editor/src/labs/lab-core.js').then(({ answerHtml }) => {
        card.querySelectorAll('[data-answer]').forEach((el) => {
          const d = r.details[Number(el.dataset.answer)];
          el.innerHTML = answerHtml(d.userAnswer === '(leer)' ? '' : d.userAnswer, d.answerFormat) || '<em>leer</em>';
        });
      }).catch(() => {});
    }
    // SQL-Abfragen: Abgabe neben der Musterlösung, Unterschiede markiert (lm-editor sql-ui.js sqlCompareView).
    card.querySelectorAll('.result-detail-item[data-di]').forEach((item) => {
      const d = r.details[Number(item.dataset.di)];
      if (d?.moduleType !== 'sqlLab' || !String(d.moduleId || '').startsWith('lab:') || !d.inDoc) return;
      const wrap = document.createElement('div');
      wrap.className = 'result-sql-compare';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = '🔍 Mit Musterlösung vergleichen';
      wrap.appendChild(btn);
      item.querySelector('div')?.appendChild(wrap);
      btn.addEventListener('click', async () => {
        if (wrap.querySelector('.sql-compare')) { wrap.querySelector('.sql-compare').remove(); btn.textContent = '🔍 Mit Musterlösung vergleichen'; return; }
        btn.disabled = true;
        try {
          const res = await this.app.api.getResultLab(r.id, String(d.moduleId).slice(4));
          if (!res?.preset) throw new Error(res?.message || 'Musterlösung nicht gefunden.');
          const { sqlCompareView } = await import('../../lm-editor/src/labs/sql-ui.js');
          const query = d.sql?.query ?? (d.userAnswer === '(leer)' ? '' : String(d.userAnswer || ''));
          const writes = Array.isArray(d.sql?.writes) ? d.sql.writes : [];
          wrap.appendChild(await sqlCompareView({ preset: res.preset, query, writes }));
          btn.textContent = 'Vergleich schließen';
        } catch (e) {
          this.app.showToast(e.message || 'Vergleich nicht möglich.', 'error');
        } finally { btn.disabled = false; }
      });
    });
    // Antwortfelder und Zeichnungen: Musterlösung des Labors und Lösungskästen derselben Aufgabe im Dokument (Korrekturhilfe).
    card.querySelectorAll('.result-detail-item[data-di]').forEach((item) => {
      const d = r.details[Number(item.dataset.di)];
      if ((d?.moduleType !== 'textAnswer' && d?.moduleType !== 'drawingAnswer' && d?.moduleType !== 'codeLab') || !String(d.moduleId || '').startsWith('lab:') || !d.inDoc) return;
      const wrap = document.createElement('div');
      wrap.className = 'result-sql-compare result-answer-compare';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = '🔍 Mit Musterlösung vergleichen';
      wrap.appendChild(btn);
      item.querySelector('div')?.appendChild(wrap);
      btn.addEventListener('click', async () => {
        const open = wrap.querySelector('.answer-compare');
        if (open) { open.remove(); btn.textContent = '🔍 Mit Musterlösung vergleichen'; return; }
        btn.disabled = true;
        try {
          const res = await this.app.api.getResultLab(r.id, String(d.moduleId).slice(4));
          if (!res?.answer) throw new Error(res?.message || 'Musterlösung nicht gefunden.');
          wrap.appendChild(await this._answerSolutionView(res.answer));
          btn.textContent = 'Musterlösung schließen';
        } catch (e) {
          this.app.showToast(e.message || 'Musterlösung nicht verfügbar.', 'error');
        } finally { btn.disabled = false; }
      });
    });
    // ESP32-Labor: die Abgabe im Labor öffnen – Programm laufen lassen, Taster drücken, Prüfungen wiederholen.
    card.querySelectorAll('.result-detail-item[data-di]').forEach((item) => {
      const d = r.details[Number(item.dataset.di)];
      if (d?.codeLang !== 'esp32' || !String(d.moduleId || '').startsWith('lab:') || !d.inDoc) return;
      const wrap = item.querySelector('.result-answer-compare') || item.querySelector('div');
      if (!wrap) return;
      if (d.serverChecked) {
        const tag = document.createElement('span');
        tag.className = 'lab-hint';
        tag.textContent = ' · auf dem Server geprüft';
        tag.title = 'Die Prüfungen liefen bei der Abgabe auf dem Server – Punkte aus dem Browser zählen nicht.';
        item.querySelector('strong')?.after(tag);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = '▶ Im Labor öffnen';
      btn.title = 'Das abgegebene Programm auf der Platine ausprobieren (ändert die Abgabe nicht)';
      wrap.appendChild(btn);
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await this.app.api.getResultLab(r.id, String(d.moduleId).slice(4)).catch(() => null);
          const esp = res?.esp || {};
          const { openLabViewer } = await import('../../lm-editor/src/labs/labs.js');
          const code = d.userAnswer === '(leer)' ? '' : String(d.userAnswer || '');
          await openLabViewer(
            { type: 'lab', id: String(d.moduleId).slice(4), lab: 'esp32', preset: { code, board: { ...(esp.board || {}), ...(d.board || {}) }, inputs: esp.inputs || {}, tests: esp.tests || [], examples: false } },
            { title: `ESP32-Programm von ${r.studentName || 'Schüler'}` });
        } catch (e) {
          this.app.showToast(e.message || 'Labor lässt sich nicht öffnen.', 'error');
        } finally { btn.disabled = false; }
      });
    });
    // Klassenarbeit: Punkte der Lehrkraft je Antwort (Antwortfelder, Zeichnungen; SQL-Labor zum Nachbessern),
    // alles unter der Aufgabe, zu der es gehört.
    if (r.mode === 'exam') {
      this._gradingControls(card, r, onDeleted, onGraded);
      const known = this._examTasks.get(examDocsKey(r));
      if (known) this._groupByTask(card, r, known);
      else this.examTasksOf(r).then((info) => this._groupByTask(card, r, info));
    }

    card.querySelector('.btn-delete-result').addEventListener('click', async () => {
      await this.app.api.deleteQuizResult(r.id);
      this.app.showToast(t('results.deleted'), 'info');
      onDeleted();
    });
    return card;
  }

  /**
   * Aufgaben (Nummer, Titel, Text) zu den Antworten einer Klassenarbeit, je Dokument einmal geladen.
   * Gibt es das Dokument nicht mehr, ist die Liste leer – dann bleiben die Antworten ohne Nummer.
   */
  async examTasksOf(r, { fresh = false } = {}) {
    const key = examDocsKey(r);
    if (!fresh && this._examTasks.has(key)) return this._examTasks.get(key);
    const res = key ? await this.app.api.getResultTasks(r.id).catch(() => null) : null;
    const info = { tasks: new Map((res?.tasks || []).map((x) => [x.key, x])), byModule: res?.byModule || {} };
    if (!key || res?.tasks) this._examTasks.set(key, info);
    return info;
  }

  /** Antworten einer Klassenarbeit unter ihre Aufgaben ordnen: je Aufgabe aufklappbar mit Nummer, Text und Punkten. */
  _groupByTask(card, r, info) {
    const list = card.querySelector('.result-detail-list');
    if (!list || list.querySelector('.result-task')) return;
    const groups = [];
    list.querySelectorAll('.result-detail-item[data-di]').forEach((item) => {
      const d = r.details[Number(item.dataset.di)];
      const task = info.tasks.get(info.byModule[String(d.moduleId || '')]) || null;
      const same = task && groups.find((g) => g.task === task);
      if (same) { same.items.push(item); same.answers.push(d); } else groups.push({ task, items: [item], answers: [d] });
    });
    // Überschriften darüber („1.1 ERM“) einmal, bevor ihre erste Teilaufgabe kommt.
    const shown = new Set(groups.map((g) => g.task?.key));
    const chain = (task) => {
      const p = info.tasks.get(task?.parent);
      if (!p || shown.has(p.key)) return;
      chain(p);
      shown.add(p.key);
      const head = document.createElement('div');
      head.className = 'result-task-parent';
      head.innerHTML = `<div class="result-task-parent-title"><span class="result-task-no">${escapeHtml(p.no)}</span> ${richText(p.title)}</div>`;
      if (p.blocks.length) {
        const text = document.createElement('details');
        text.dataset.key = `text:${p.key}`;
        text.innerHTML = '<summary>Text zur Aufgabe</summary>';
        text.appendChild(taskText(p.blocks));
        head.appendChild(text);
      }
      list.appendChild(head);
    };
    groups.forEach(({ task, items, answers }, i) => {
      chain(task);
      const s = taskScore(task, answers);
      const box = document.createElement('details');
      box.className = `result-task ${s.state}${items.length === 1 ? ' result-task-single' : ''}`;
      box.dataset.key = task ? `task:${task.key}` : `answer:${i}`;
      const d = answers[0];
      const title = task ? richText(task.title) : escapeHtml(d.moduleName || d.moduleTitle || d.title || 'Aufgabe');
      const no = task ? task.no : info.tasks.size ? '' : `${i + 1}.`;
      box.innerHTML = `<summary><span class="result-detail-icon">${s.icon}</span>
        <span class="result-task-title">${no ? `<span class="result-task-no">${escapeHtml(no)}</span> ` : ''}${title}</span>
        <span class="result-task-pts">${s.text}</span></summary>`;
      if (task?.blocks.length) box.appendChild(taskText(task.blocks));
      box.append(...items);
      list.appendChild(box);
    });
    const bar = document.createElement('div');
    bar.className = 'result-task-bar';
    bar.innerHTML = `<button type="button" class="btn btn-secondary btn-sm" data-all="1">Alle Aufgaben aufklappen</button>
      <button type="button" class="btn btn-secondary btn-sm" data-all="">Alle zuklappen</button>`;
    bar.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      list.querySelectorAll('details.result-task').forEach((x) => { x.open = !!b.dataset.all; });
    }));
    list.prepend(bar);
  }

  /** Musterlösung eines Antwortfelds bzw. einer Zeichnung: eigene Lösung des Labors + Lösungskästen der Aufgabe. */
  async _answerSolutionView({ lab, format, solution, blocks }) {
    const box = document.createElement('div');
    box.className = 'answer-compare';
    const parts = [];
    if ((lab === 'code' || lab === 'esp32') && typeof solution === 'string' && solution.trim()) {
      parts.push(`<pre class="ans-shown ans-code">${escapeHtml(solution)}</pre>`);
    } else if (lab === 'antwort' && typeof solution === 'string' && solution.trim()) {
      const { answerHtml } = await import('../../lm-editor/src/labs/lab-core.js');
      parts.push(`<div class="ans-shown${format === 'code' ? ' ans-code' : ''}">${answerHtml(solution, format)}</div>`);
    } else if (lab === 'zeichnung' && solution && /^(data:image\/svg\+xml;base64,|https:\/\/|\/api\/)/.test(String(solution.src || ''))) {
      parts.push(`<div class="ans-drawing"><img src="${escapeHtml(solution.src)}" alt="Musterlösung" style="max-width:100%"></div>`);
    }
    if (lab === 'struktogramm' && Array.isArray(solution?.tree)) {
      const { labSvg } = await import('../../lm-editor/src/labs/lab-core.js');
      parts.push(`<div class="ans-drawing">${labSvg({ lab, preset: { tree: solution.tree, view: solution.view } })}</div>`);
    }
    if (Array.isArray(blocks) && blocks.length) {
      const { renderDocSpecHtml } = await import('../../lm-editor/src/doc/docspec.js');
      parts.push(renderDocSpecHtml({ content: blocks }, { showSolutions: true }));
    }
    box.innerHTML = parts.length
      ? `<div class="answer-compare-label">Musterlösung</div>${parts.join('')}`
      : '<em>Zu dieser Aufgabe steht keine Musterlösung im Dokument (weder im Antwortfeld noch als Lösungskasten).</em>';
    return box;
  }

  /**
   * Punkte und Kommentar je Antwort einer Klassenarbeit – gespeichert am Ergebnis, die Summe rechnet der Server.
   * `onGraded`: nach dem Speichern (`r` ist schon aktuell), z. B. für die Punktetabelle darüber.
   */
  _gradingControls(card, r, onChanged, onGraded = null) {
    card.querySelectorAll('.result-detail-item[data-di]').forEach((item) => {
      const d = r.details[Number(item.dataset.di)];
      if (!d || d.informational || !d.pts || !d.moduleId) return;
      const manual = d.moduleType === 'textAnswer' || d.moduleType === 'drawingAnswer' || d.moduleType === 'sqlLab' || d.moduleType === 'codeLab' || d.moduleType === 'logikLab';
      if (!manual) return;
      const max = Number(d.pts.max) || 0;
      const box = document.createElement('div');
      box.className = 'result-grade';
      const value = d.graded ? d.gradedPts ?? d.pts.earned : d.pending ? '' : d.pts.earned;
      box.innerHTML = `<label>Punkte <input type="number" class="search-input result-grade-pts" min="0" max="${max}" step="0.5" value="${value}" style="width:5.5em"> / ${fmtPts(max)}</label>
        <input type="text" class="search-input result-grade-comment" maxlength="2000" placeholder="Kommentar (optional)" value="${escapeHtml(d.comment || '')}">
        <button type="button" class="btn btn-primary btn-sm result-grade-save">Speichern</button>
        ${d.graded && (d.moduleType === 'sqlLab' || d.moduleType === 'logikLab' || (d.moduleType === 'codeLab' && !d.pending)) ? '<button type="button" class="btn btn-secondary btn-sm result-grade-auto" title="Wieder die automatische Bewertung">automatisch</button>' : ''}
        <span class="hint result-grade-msg"></span>`;
      item.querySelector('div')?.appendChild(box);
      const send = async (earned) => {
        const msg = box.querySelector('.result-grade-msg');
        msg.textContent = 'Speichert …';
        const res = await this.app.api.gradeResult(r.id, { moduleId: d.moduleId, earned, comment: box.querySelector('.result-grade-comment').value });
        if (!res || res.statusCode >= 400 || !res.id) { msg.textContent = res?.message || 'Nicht gespeichert.'; return; }
        Object.assign(r, res);
        const fresh = this._renderResultCard(r, onChanged, onGraded);
        fresh.querySelector('details.result-details')?.setAttribute('open', '');
        // Was aufgeklappt war, bleibt nach dem Speichern offen.
        const open = new Set([...card.querySelectorAll('details[data-key]')].filter((x) => x.open).map((x) => x.dataset.key));
        fresh.querySelectorAll('details[data-key]').forEach((x) => { x.open = open.has(x.dataset.key); });
        card.replaceWith(fresh);
        onGraded?.(r);
        this.app.showToast(`Gespeichert – Summe ${fmtPts(res.score)} / ${fmtPts(res.totalQuestions)} P.`, 'success');
      };
      box.querySelector('.result-grade-save').addEventListener('click', () => {
        const raw = box.querySelector('.result-grade-pts').value.trim().replace(',', '.');
        if (raw === '') { send(null); return; }
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > max) { box.querySelector('.result-grade-msg').textContent = `0 bis ${fmtPts(max)} Punkte.`; return; }
        send(n);
      });
      box.querySelector('.result-grade-auto')?.addEventListener('click', () => { box.querySelector('.result-grade-comment').value = ''; send(null); });
    });
  }
}
