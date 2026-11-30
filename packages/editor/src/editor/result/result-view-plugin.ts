import type { Range } from '@codemirror/state'
import {
  activateHover,
  closeHoverTooltip,
  closeHoverTooltips,
  Decoration,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view'
import { CalcValue } from '@compio/calculator'
import { isMobileLayout } from '../mobile-layout'
import { calcResultHoverTooltip } from './result-tooltip'
import { copyTextToClipboard } from '../clipboard'
import { formatResult, formatResultParts } from './result-format'
import { countTo, setCounter, stopCounter } from './result-counter'
import { calcRangesField, getCalcRanges, getRatesStore } from '../values-field'
import { parsePairKey } from '@compio/calculator'
import { CurrencyRateUpdated } from '../effects'

/** Value currently rendered by a pill; event handlers read it so reused DOM stays current. */
const pillValues = new WeakMap<HTMLElement, CalcValue>()

/**
 * Inline widget rendering a calculation result next to its source range.
 *
 * Equality is based on the displayed value (and binding name, when present),
 * so the underlying DOM node is reused across transactions whenever the
 * result is unchanged. When the result changes, `updateDOM` patches the
 * existing pill and counts its number to the new value.
 */
class ResultWidget extends WidgetType {
  readonly value: CalcValue
  /** Play the appear animation the first time this widget is drawn. */
  #enter: boolean

  constructor(value: CalcValue, enter = false) {
    super();
    this.value = value;
    this.#enter = enter;
  }

  eq(other: ResultWidget): boolean {
    const a = this.value;
    const b = other.value;
    if (a.error !== b.error || a.name !== b.name || a.unit !== b.unit) return false;
    if (a.error != null) return true;
    return a.result != null && b.result != null && a.result.eq(b.result);
  }

  toDOM(view: EditorView): HTMLElement {
    // Two-element layout: the outer span has no visible style and sits flush
    // against the line's last character so the caret (which CodeMirror draws
    // at the widget's outer-left edge for `side: 1`) lands on the real text
    // boundary. The visible pill is an inner element, separated from the text
    // by transparent padding on the outer.
    const wrap = document.createElement('span');
    wrap.className = 'cm-calc-result';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.userSelect = 'none';

    const pill = document.createElement('span');
    if (this.value.error != null) {
      // KEEP IT FOR DEBUGGING
      pill.className = 'cm-calc-result__pill cm-calc-result__pill--error';
      pill.textContent = '= Error';
      pill.title = this.value.error;
    } else {
      pill.className = 'cm-calc-result__pill';
      const sign = document.createElement('span');
      sign.className = 'cm-calc-result__sign';
      const number = document.createElement('span');
      number.className = 'cm-calc-result__number';
      const unit = document.createElement('span');
      unit.className = 'cm-calc-result__unit';
      pill.append(sign, number, unit);
      this.#render(pill, false);

      if (this.#enter) {
        // Only once: a widget redrawn after scrolling back into view stays still.
        this.#enter = false;
        pill.classList.add('cm-calc-result__pill--enter');
        pill.addEventListener('animationend', () => {
          pill.classList.remove('cm-calc-result__pill--enter');
        }, { once: true });
      }

      let open = false;
      const activate = (e: Event) => {
        e.preventDefault();
        if (isMobileLayout(view.state)) {
          if (open) {
            view.dispatch({
              effects: closeHoverTooltip(calcResultHoverTooltip)
            })
            open = false;
            return;
          }
          const pos = view.posAtDOM(pill);
          view.dispatch({ effects: closeHoverTooltips });
          activateHover(view, pos, 1, {
            tooltip: calcResultHoverTooltip,
            until: (tr) => tr.selection != null,
          });
          open = true;
          return;
        }
        const value = pillValues.get(pill);
        if (value) copyResult(value, () => focusLine(view, pill));
      };
      pill.addEventListener('touchend', activate);
      pill.addEventListener('click', activate);
    }
    wrap.appendChild(pill);

    return wrap;
  }

  /** Reuses the pill for a changed result: the sign or unit swaps at once, the number counts. */
  updateDOM(dom: HTMLElement): boolean {
    if (this.value.error != null) return false;
    const pill = dom.querySelector<HTMLElement>('.cm-calc-result__pill');
    if (pill == null || pill.classList.contains('cm-calc-result__pill--error')) return false;
    this.#render(pill, true);
    return true;
  }

  destroy(dom: HTMLElement): void {
    const number = dom.querySelector<HTMLElement>('.cm-calc-result__number');
    if (number) stopCounter(number);
  }

  ignoreEvent(): boolean {
    return true;
  }

  #render(pill: HTMLElement, animate: boolean): void {
    const number = pill.querySelector<HTMLElement>('.cm-calc-result__number')!;
    const sign = pill.querySelector<HTMLElement>('.cm-calc-result__sign')!;
    const unit = pill.querySelector<HTMLElement>('.cm-calc-result__unit')!;
    const parts = formatResultParts(this.value);
    const result = this.value.result ?? null;
    pillValues.set(pill, this.value);
    // A sign goes before the number (`$1 234.50`); a code or unit after it (`3 CAD`).
    sign.textContent = parts.sign ?? '';
    unit.textContent = parts.sign == null && parts.unit ? ` ${parts.unit}` : '';
    if (animate) countTo(number, result, parts.number);
    else setCounter(number, result, parts.number);
  }
}

function focusLine(view: EditorView, dom: HTMLSpanElement) {
  if (view.state.readOnly) return;
  const pos = view.posAtDOM(dom);
  view.dispatch({
    selection: { anchor: pos }
  });
  if (!view.hasFocus) view.focus();
}

function copyResult(value: CalcValue, cb?: () => void): void {
  if (value.error != null) return;
  const res = copyTextToClipboard(formatResult(value));
  if (cb) cb();
  res.clear();
}

/**
 * Walks the current `calcRangesField` and emits a widget decoration anchored
 * at the end of the line each value occupies. The grammar's `lineEnd` token
 * is part of the value's range, so we anchor at `doc.lineAt(from).to` to land
 * BEFORE the trailing newline (or at EOF for the last row).
 *
 * `previous` holds the last decorations mapped onto this document. A result on
 * a line that had none there is new and plays the appear animation; without
 * `previous` (the first build) nothing animates.
 */
function buildDecorations(view: EditorView, previous?: DecorationSet): DecorationSet {
  const set = getCalcRanges(view.state);
  if (set.size === 0) return Decoration.none;

  const widgets: Range<Decoration>[] = []
  const doc = view.state.doc;
  const cursor = set.iter();
  while (cursor.value !== null) {
    const line = doc.lineAt(cursor.from);
    if (!cursor.value.error && !cursor.value.primitive) {
      let enter = false;
      if (previous) {
        enter = true;
        // `line.to + 1`: pressing Enter at a line's end carries its widget
        // (side 1) to the start of the new line below.
        previous.between(line.from, Math.min(line.to + 1, doc.length), () => {
          enter = false;
          return false;
        });
      }
      widgets.push(
        Decoration.widget({
          widget: new ResultWidget(cursor.value, enter),
          side: 1,
        }).range(line.to),
      )
    }
    cursor.next();
  }
  return Decoration.set(widgets, true);
}

/**
 * View plugin that mirrors `calcRangesField` as a `DecorationSet`.
 *
 * Decorations live on the view (not in state) because they're a pure
 * presentation concern; we just rebuild them whenever the field's reference
 * changes (i.e., the calculator recomputed). Reference equality on the field's
 * value avoids unnecessary work when only the selection or viewport moved.
 */
export const calcResultsPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    subscriptions: (() => void)[] = [];

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }

    update(update: ViewUpdate): void {
      const before = update.startState.field(calcRangesField);
      const after = update.state.field(calcRangesField);
      if (this.subscriptions.length > 0) this.subscriptions.forEach(sub => sub());
      this.subscriptions = after.awaitedRates
        .map((pairKey) => {
          return this.subscribeToCurrencyRateUpdate(pairKey, update.view)
        })
        .filter((v) => v != null);
      if (before !== after) {
        this.decorations = buildDecorations(update.view, this.decorations.map(update.changes));
      }
    }

    subscribeToCurrencyRateUpdate(pairKey: string, view: EditorView) {
      const pair = parsePairKey(pairKey);
      if (!pair) return;
      return getRatesStore(view.state).subscribe(pair.from, pair.to, (state) => {
        if (!state.entry) return;
        view.dispatch({ effects: CurrencyRateUpdated.of(null) })
      });
    }
  },
  {
    decorations: (v) => v.decorations,
  },
)
