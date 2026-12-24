import { inputBridge } from '../input/bridge';
import type { WorldKey } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import { glideIcon, wingsIcon, jumpIcon, mouseIcon, padButtonIcon, starIcon, stickIcon, swipeIcon, updraftIcon, weaponIcon } from './icons';

export type Device = 'keyboard' | 'touch' | 'gamepad';

const key = (label: string, wide = false) => `<kbd class="cp-key${wide ? ' wide' : ''}">${label}</kbd>`;
/** The four movement keys laid out like on the keyboard (ZQSD on AZERTY, WASD on QWERTY). */
export const moveKeys = () => {
  const k = inputBridge.keyLabels;
  return `<span class="cp-keys4">${key(k.up)}${key(k.left)}${key(k.down)}${key(k.right)}</span>`;
};
const ico = (svg: string) => `<span class="cp-hint-ico">${svg}</span>`;

/** Title-screen recap: three chips adapted to the device in hand (four in the zombie world: + attack). */
export function controlChips(device: Device, world: WorldKey = 'cite'): string {
  const chip = (icon: string, text: string, cls = '') => `<div class="cp-chip${cls}">${icon}<span>${text}</span></div>`;
  const z = isZombieWorld(world);
  if (device === 'touch') {
    return chip(ico(stickIcon()), 'Pouce gauche<br><b>Bouger</b>')
      + chip(ico(swipeIcon), 'Pouce droit<br><b>Regarder</b>')
      + chip(ico(jumpIcon), z ? 'Bouton<br><b>Sauter</b>' : 'Bouton<br><b>Sauter · Planer</b>')
      + (z ? chip(ico(weaponIcon('epee')), 'Bouton rouge<br><b>Attaquer</b>', ' cp-chip-attack') : '');
  }
  if (device === 'gamepad') {
    return chip(ico(stickIcon('L')), '<b>Bouger</b>')
      + chip(ico(stickIcon('R')), '<b>Regarder</b>')
      + chip(ico(padButtonIcon('A')), '<b>Sauter · Planer</b>')
      + (z ? chip(ico(padButtonIcon('X', '#6cb8ff')), '<b>Attaquer</b>', ' cp-chip-attack') : '');
  }
  return chip(moveKeys(), '<b>Bouger</b>')
    + chip(ico(mouseIcon), '<b>Regarder</b>')
    + chip(key('Espace', true), '<b>Sauter · Planer</b>')
    + (z ? chip(`<span class="cp-chip-or">${ico(mouseIcon)}<small>clic</small>${key('F')}</span>`, '<b>Attaquer</b>', ' cp-chip-attack') : '');
}

export type HintId = 'move' | 'look' | 'jump' | 'glideIntro' | 'glide' | 'updraftNear' | 'updraftIn' | 'finale' | 'attack' | 'weapons';

/** In-game contextual hint, worded for the device in hand; `wings` = the hero flies with its own wings. */
export function hintHtml(id: HintId, device: Device, wings = false): string {
  const fly = wings ? 'voler avec tes ailes' : 'planer', flyIcon = wings ? wingsIcon : glideIcon;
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
      if (device === 'touch') return `${ico(flyIcon)}<span>Saute, puis <b>appuie encore</b> en l'air pour ${fly}</span>`;
      if (device === 'gamepad') return `${ico(padButtonIcon('A'))}<span>Saute, puis <b>appuie encore</b> en l'air pour ${fly}</span>`;
      return `${key('Espace', true)}<span>Saute, puis <b>appuie encore</b> en l'air pour ${fly}</span>`;
    case 'glide':
      if (device === 'touch') return `${ico(flyIcon)}<span>En l'air : <b>appuie</b> pour ${fly} !</span>`;
      if (device === 'gamepad') return `${ico(padButtonIcon('A'))}<span>En l'air : <b>appuie</b> pour ${fly} !</span>`;
      return `${key('Espace', true)}<span>En l'air : <b>appuie</b> pour ${fly} !</span>`;
    case 'updraftNear':
      return `${ico(updraftIcon)}<span>Entre dans le <b>courant magique</b> pour t'envoler</span>`;
    case 'updraftIn':
      return `${ico(updraftIcon)}<span><b>Courant ascendant !</b> Laisse-toi porter…</span>`;
    case 'finale':
      return `${ico(starIcon)}<span>La cité se réveille… <b>regarde le beffroi !</b></span>`;
    case 'attack':
      if (device === 'touch') return `${ico(weaponIcon('poings'))}<span>Appuie sur le <b>bouton rouge</b> pour attaquer les zombies</span>`;
      if (device === 'gamepad') return `${ico(padButtonIcon('X', '#6cb8ff'))}<span>pour <b>attaquer</b> les zombies</span>`;
      if (inputBridge.pointerLocked || inputBridge.lockRefused) return `${ico(mouseIcon)}<span><b>Clique</b> ou appuie sur ${key('F')} pour attaquer</span>`;
      return `${key('F')}<span>pour <b>attaquer</b> les zombies</span>`;
    case 'weapons':
      if (device === 'touch') return `${ico(weaponIcon('epee'))}<span><b>Touche une arme</b> de la barre pour la prendre en main</span>`;
      if (device === 'gamepad') return `${ico(padButtonIcon('LB', '#d8dcff'))}<span>${'<b>LB</b> / <b>RB</b>'} pour changer d’arme</span>`;
      return `<span class="cp-hint-keys">${key('1')}…${key('5')}</span><span>ou ${key(inputBridge.keyLabels.cycle)} / la <b>molette</b> pour changer d’arme</span>`;
  }
}
