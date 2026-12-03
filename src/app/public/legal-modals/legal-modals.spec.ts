import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LegalModals } from './legal-modals';
// @ts-expect-error Bootstrap's JavaScript package has no bundled declarations.
import Modal from 'bootstrap/js/dist/modal';

describe('Legal modals Bootstrap focus lifecycle', () => {
  let fixture: ComponentFixture<LegalModals>;
  let opener: HTMLButtonElement;
  let instance: any;

  const emitted = (element: HTMLElement, name: string) => new Promise<void>(resolve =>
    element.addEventListener(name, () => resolve(), { once: true }));

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [LegalModals], providers: [provideRouter([])] }).compileComponents();
    fixture = TestBed.createComponent(LegalModals);
    fixture.detectChanges();
    opener = document.createElement('button');
    opener.textContent = 'Open legal document';
    document.body.appendChild(opener);
  });

  afterEach(() => {
    instance?.dispose();
    instance = undefined;
    fixture.destroy();
    opener.remove();
    document.body.classList.remove('modal-open');
  });

  async function open(id: string) {
    const element = fixture.nativeElement.querySelector(`#${id}`) as HTMLElement;
    opener.focus();
    instance = new Modal(element);
    const shown = emitted(element, 'shown.bs.modal');
    instance.show(opener);
    await shown;
    const close = element.querySelector('button')!;
    close.focus();
    expect(document.activeElement).toBe(close);
    return element;
  }

  for (const id of ['idModalTerminosCondiciones', 'idModalPoliticaPrivacidad']) {
    for (const method of ['button', 'escape', 'outside']) {
      it(`${id}: releases focus before aria-hidden and restores opener on ${method}`, async () => {
        const element = await open(id);
        let appliedAriaHidden = false;
        const setAttribute = element.setAttribute.bind(element);
        spyOn(element, 'setAttribute').and.callFake((name, value) => {
          if (name === 'aria-hidden' && String(value) === 'true') {
            appliedAriaHidden = true;
            expect(element.contains(document.activeElement)).toBeFalse();
          }
          setAttribute(name, value);
        });
        const hidden = emitted(element, 'hidden.bs.modal');
        if (method === 'button') element.querySelector('button')!.click();
        if (method === 'escape') element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        if (method === 'outside') {
          element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          element.click();
        }
        await hidden;
        expect(appliedAriaHidden).toBeTrue();
        expect(element.getAttribute('aria-hidden')).toBe('true');
        expect(document.activeElement).toBe(opener);
      });
    }
  }

  it('preserves focus when Bootstrap hide is cancelled', async () => {
    const element = await open('idModalTerminosCondiciones');
    element.addEventListener('hide.bs.modal', event => event.preventDefault(), { once: true });
    instance.hide();
    await Promise.resolve();
    expect(document.activeElement).toBe(element.querySelector('button'));
    expect(element.classList.contains('show')).toBeTrue();
    const hidden = emitted(element, 'hidden.bs.modal');
    instance.hide();
    await hidden;
  });

  it('does not steal focus moved outside during closing', async () => {
    const element = await open('idModalPoliticaPrivacidad');
    const other = document.createElement('button');
    document.body.appendChild(other);
    try {
      const hidden = emitted(element, 'hidden.bs.modal');
      instance.hide();
      other.focus();
      await hidden;
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });
});
