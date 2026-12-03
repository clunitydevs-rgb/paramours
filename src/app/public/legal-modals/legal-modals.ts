import { Component, inject } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { PoliticaPrivacidad } from '../politica-privacidad/politica-privacidad';
import { TerminosCondiciones } from '../terminos-condiciones/terminos-condiciones';

@Component({
  selector: 'app-legal-modals',
  imports: [TerminosCondiciones, PoliticaPrivacidad],
  templateUrl: './legal-modals.html',
  styleUrl: './legal-modals.css'
})
export class LegalModals {
  private readonly router = inject(Router);
  private readonly openers = new WeakMap<HTMLElement, HTMLElement>();
  readonly geographicPage = toSignal(this.router.events.pipe(
    filter(event => event instanceof NavigationEnd),
    startWith(null),
    map(() => /^\/escort-[^/?#]+(?:[/?#]|$)/.test(this.router.url))
  ), { initialValue: false });

  rememberOpener(event: Event): void {
    const modal = event.currentTarget as HTMLElement;
    const opener = (event as Event & { relatedTarget?: HTMLElement }).relatedTarget
      ?? modal.ownerDocument.activeElement;
    this.openers.delete(modal);
    if (opener instanceof HTMLElement && !modal.contains(opener)) {
      this.openers.set(modal, opener);
    }
  }

  releaseFocus(event: Event): void {
    const modal = event.currentTarget as HTMLElement;
    // Bootstrap first completes the cancellable hide event and disables its focus
    // trap. Release focus before the fade finishes and aria-hidden is applied.
    queueMicrotask(() => {
      if (event.defaultPrevented || modal.classList.contains('show')) return;
      const focused = modal.ownerDocument.activeElement;
      if (focused instanceof HTMLElement && modal.contains(focused)) focused.blur();
    });
  }

  restoreFocus(event: Event): void {
    const modal = event.currentTarget as HTMLElement;
    const opener = this.openers.get(modal);
    this.openers.delete(modal);
    const focused = modal.ownerDocument.activeElement;
    // Do not steal focus if another control or modal has already received it.
    if (focused !== modal.ownerDocument.body && focused && !modal.contains(focused)) return;
    if (opener?.isConnected && !opener.matches(':disabled, [aria-disabled="true"]')
      && !opener.closest('[inert], [aria-hidden="true"]') && opener.getClientRects().length) {
      opener.focus({ preventScroll: true });
    }
  }
}
