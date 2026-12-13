import { inputBridge } from '../input/bridge';
import { glideIcon, jumpIcon, mouseIcon, padButtonIcon, starIcon, stickIcon, swipeIcon, updraftIcon } from './icons';

export type Device = 'keyboard' | 'touch' | 'gamepad';

const key = (label: string, wide = false) => `<kbd class="cp-key${wide ? ' wide' : ''}">${label}</kbd>`;
/** The four movement keys laid out like on the keyboard (ZQSD on AZERTY, WASD on QWERTY). */
export const moveKeys = () => {
  const k = inputBridge.keyLabels;
  return `<span class="cp-keys4">${key(k.up)}${key(k.left)}${key(k.down)}${key(k.right)}</span>`;
};
const ico = (svg: string) => `<span class="cp-hint-ico">${svg}</span>`;

/** Title-screen recap: three chips adapted to the device in hand. */
export function controlChips(device: Device): string {
  const chip = (icon: string, text: string) => `<div class="cp-chip">${icon}<span>${text}</span></div>`;
  if (device === 'touch') {
    return chip(ico(stickIcon()), 'Pouce gauche<br><b>Bouger</b>')
      + chip(ico(swipeIcon), 'Pouce droit<br><b>Regarder</b>')
      + chip(ico(jumpIcon), 'Bouton<br><b>Sauter · Planer</b>');
  }
  if (device === 'gamepad') {
    return chip(ico(stickIcon('L')), '<b>Bouger</b>')
      + chip(ico(stickIcon('R')), '<b>Regarder</b>')
      + chip(ico(padButtonIcon('A')), '<b>Sauter · Planer</b>');
  }
  return chip(moveKeys(), '<b>Bouger</b>')
    + chip(ico(mouseIcon), '<b>Regarder</b>')
    + chip(key('Espace', true), '<b>Sauter · Planer</b>');
}

export type HintId = 'move' | 'look' | 'jump' | 'glideIntro' | 'glide' | 'updraftNear' | 'updraftIn' | 'finale';

/** In-game contextual hint, worded for the device in hand. */
export function hintHtml(id: HintId, device: Device): string {
  switch (id) {
    case 'move':
      if (device === 'touch') return `${ico(stickIcon())}<span>Pose ton <b>pouce gauche</b> et glisse pour avancer</span>`;
      if (device === 'gamepad') return `${ico(stickIcon('L'))}<span><b>Stick gauche</b> pour te déplacer</span>`;
      return `${moveKeys()}<span>ou les <b>flèches</b> pour te déplacer</span>`;
    case 'look':
      if (device === 'touch') return `${ico(swipeIcon)}<span>Glisse le <b>pouce droit</b> pour regarder autour de toi</span>`;
      if (device === 'gamepad') return `${ico(stickIcon('R'))}<span><b>Stick droit</b> pour regarder autour de toi</span>`;
      if (inputBridge.pointerLocked) return `${ico(mouseIcon)}<span>Bouge la <b>souris</b> pour regarder autour de toi</span>`;
      if (inputBridge.lockRefused) return `${ico(mouseIcon)}<span><b>Maintiens le clic</b> et glisse pour regarder autour de toi</span>`;
      return `${ico(mouseIcon)}<span><b>Clique</b> dans le jeu pour diriger la caméra à la souris</span>`;
    case 'jump':
      if (device === 'touch') return `${ico(jumpIcon)}<span>Appuie sur le <b>bouton</b> pour sauter</span>`;
      if (device === 'gamepad') return `${ico(padButtonIcon('A'))}<span>pour <b>sauter</b></span>`;
      return `${key('Espace', true)}<span>pour <b>sauter</b></span>`;
    case 'glideIntro':
      if (device === 'touch') return `${ico(glideIcon)}<span>Saute, puis <b>appuie encore</b> en l'air pour planer</span>`;
      if (device === 'gamepad') return `${ico(padButtonIcon('A'))}<span>Saute, puis <b>appuie encore</b> en l'air pour planer</span>`;
      return `${key('Espace', true)}<span>Saute, puis <b>appuie encore</b> en l'air pour planer</span>`;
    case 'glide':
      if (device === 'touch') return `${ico(glideIcon)}<span>En l'air : <b>appuie</b> pour planer !</span>`;
      if (device === 'gamepad') return `${ico(padButtonIcon('A'))}<span>En l'air : <b>appuie</b> pour planer !</span>`;
      return `${key('Espace', true)}<span>En l'air : <b>appuie</b> pour planer !</span>`;
    case 'updraftNear':
      return `${ico(updraftIcon)}<span>Entre dans le <b>courant magique</b> pour t'envoler</span>`;
    case 'updraftIn':
      return `${ico(updraftIcon)}<span><b>Courant ascendant !</b> Laisse-toi porter…</span>`;
    case 'finale':
      return `${ico(starIcon)}<span>La cité se réveille… <b>regarde le beffroi !</b></span>`;
  }
}
