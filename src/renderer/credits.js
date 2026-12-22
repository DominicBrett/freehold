import { FESTIVE, TRACKS } from '../audio/soundtrack.js';
import { crest } from '../ui/icons.js';
import { esc } from './markup.js';
import notices from './moderation-notices.txt';

const link = (url, title) => `<a href="${url}" target="_blank" rel="noopener">${title}</a>`;

export function credits() {
  const library = 'https://www.scottbuckley.com.au/library/';
  return `
    <h2>Credits</h2>
    <div class="credits-banner">${crest}<div>FREEHOLD<small>
      ${link('https://github.com/DominicBrett/freehold', 'Project & contributors')}</small></div></div>
    <div class="credits-columns">
      <section>
        <h3>Soundtrack</h3>
        <p>Music by ${link(library, 'Scott Buckley')} · ${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}</p>
        <ol>${TRACKS.map(([slug, name]) => `<li>${link(library + slug + '/', name + (slug.endsWith('2023') ? ' (2023 Remaster)' : ''))}</li>`).join('')}</ol>
      </section>
      <section>
        <h3>Sound design</h3>
        <p>Edited and layered from ${link('https://creativecommons.org/publicdomain/zero/1.0/', 'CC0')} recordings</p>
        <p><b>Kenney Vleugels</b><br>Casino Audio, Impact Sounds and RPG Audio</p>
        <p><b>Sam Gossner · Versilian Studios<br>Simon Dalzell · Ivy Audio</b><br>VS Chamber Orchestra Community Edition</p>
        <p><b>esh9419, subtyrant and indieground</b><br>Gentle Ocean Waves Mix (2018)</p>
        <p><b>rubberduck, qubodup, Technopeasant, AntumDeluge, mikewest and Brandon Song</b><br>Water, leaves, animals and voices</p>
        <p><b>avphillips · U.S. National Park Service</b><br>Gulls and geese, in the public domain</p>
        <h3>Art & technology</h3>
        <p>Island illustration, portraits, textures and emotes created with OpenAI image generation.</p>
        <small>Three.js · Electron · Trystero · Obscenity · esbuild</small>
        <details><summary>Chat filter licences</summary><pre>${esc(notices)}</pre></details>
      </section>
      <section class="festive">
        <h3>Christmas soundtrack</h3>
        <ol>${FESTIVE.filter(([slug]) => !TRACKS.some(track => track[0] === slug)).map(([slug, name, by]) =>
          `<li>${link(by?.url ?? library + slug + '/', name)}<small>${by ? `${by.name} · ${by.licence}` : 'Scott Buckley · CC BY 4.0'}</small></li>`).join('')}</ol>
        <small>All music is trimmed, levelled and converted to Ogg Opus for the in-game mix. The U.S. Air Force does not endorse FREEHOLD.</small>
      </section>
    </div>
    <div class="actions"><button class="btn" data-close>Back</button></div>`;
}
