import type { ComponentChildren } from 'preact';
import { go } from '../routes';
import { IconBack } from './icons';

export function Page({ title, children, back = '', wide = false }: { title: string; children: ComponentChildren; back?: string; wide?: boolean }) {
  return (
    <div class={wide ? 'page wide' : 'page'}>
      <header class="phead">
        <button class="icon-btn" aria-label="Zurück" onClick={() => go(back)}><IconBack /></button>
        <h1>{title}</h1>
      </header>
      {children}
    </div>
  );
}
