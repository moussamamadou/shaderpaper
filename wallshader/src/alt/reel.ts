/**
 * Text that changes without being laid out or painted again. Every value is written once, one under another, on a
 * strip behind a window one line high. Changing the value slides the strip, which the compositor does by itself.
 */
export function reel(el: HTMLElement, values: string[]): (i: number) => void {
  const strip = document.createElement('i');
  strip.textContent = values.join('\n');
  el.classList.add('reel');
  el.setAttribute('aria-hidden', 'true');
  el.replaceChildren(strip);
  let at = 0;
  return (i) => { if (i !== at) { at = i; strip.style.transform = `translateY(${(-100 * i) / values.length}%)`; } };
}

/** A running number of seconds, one reel per digit. Set in tenths. */
export function counter(el: HTMLElement): (tenths: number) => void {
  const digits = '0123456789'.split('');
  const cell = (cls: string, values: string[]) => { const c = document.createElement('span'); c.className = cls; el.append(c); return reel(c, values); };
  const fixed = (s: string) => el.append(Object.assign(document.createElement('span'), { textContent: s }));
  el.classList.add('count'); el.setAttribute('aria-hidden', 'true');
  const tens = cell('digit', ['\u00a0', '1', '2']), ones = cell('digit', digits);
  fixed('.');
  const tenth = cell('digit', digits);
  fixed('\u00a0s');
  return (t) => { tens(Math.floor(t / 100)); ones(Math.floor(t / 10) % 10); tenth(t % 10); };
}
