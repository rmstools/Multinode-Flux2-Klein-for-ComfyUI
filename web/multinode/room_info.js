import { translate, sourceAttribute, onLanguageChange, languageReady } from './localization.js';

const escape = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Translate the whole sentence before inserting keycaps, so each language can
// keep its own word order. Only these authored placeholders become markup.
function keyText(text) {
    return escape(translate(text)).replace(/\{(LMB|MMB|RMB|A|C|Enter|Z|Alt\+W|Ctrl|Cmd)\}/g, (_, key) =>
        `<kbd data-no-i18n>${escape(['LMB','MMB','RMB'].includes(key) ? translate(key) : key)}</kbd>`);
}
const rich = (text, tag = 'p') => `<${tag} data-rp-info-text="${escape(text)}" data-no-i18n>${keyText(text)}</${tag}>`;
const modeHelp = {
    plan: 'Load a plan, set its scale, select, move or rotate objects.',
    tools: 'Build walls, floors and ceilings. Add doors, windows and openings.',
    furniture: 'Place furniture, lights and decor. Adjust their sizes.',
    camera: 'Add cameras, aim them and choose your shot.',
    display: 'Change the colors of furniture, walls and other parts.',
    render: 'Choose the 3D look. Show or hide curtains, plinths and other details.',
    info: 'You are here: steps, navigation and shortcuts.',
};

export function roomInfoMarkup(modes = []) {
    const shortcut = (keys, label) => `<div><dt><kbd data-no-i18n>${keys}</kbd></dt><dd>${label}</dd></div>`;
    return `<div class="rp-info">
      <h3>Modes</h3>
      <p>You are on tab 7: Info. The icons above switch between these tabs.</p>
      <ol class="rp-info-modes">${modes.map(({mode, label, icon}, index) => `<li${mode === 'info' ? ' class="rp-info-mode-current"' : ''}>
        <span class="rp-info-mode-icon" aria-hidden="true">${icon}</span>
        <div><strong><span data-no-i18n>${index + 1}.</span> <span>${escape(label)}</span></strong><p>${modeHelp[mode]}</p></div>
      </li>`).join('')}</ol>
      <details open><summary>Quick start</summary>
      <ol>
        <li>Load Plan: add your floor-plan image.</li>
        ${rich('Set Scale: click both ends of a known distance with {LMB}, then enter its length in mm.', 'li')}
        <li>Building tools: draw walls, then add doors and windows.</li>
        ${rich('Primitives: choose an object and draw its size on the plan. If an arrow appears, point it where the object should face and click {LMB}.', 'li')}
        ${rich('Cameras: place a camera, point it where it should look and click {LMB}. Use {C} to choose the view.', 'li')}
        <li>Save and close: keep your changes and return to generation.</li>
      </ol>
      </details>
      <details open><summary>Navigation</summary>
        <p>Left: 2D plan. Draw walls and arrange objects. Right: 3D view. Check the room and the camera shot.</p>
        ${rich('Mouse buttons: {LMB} — left; {MMB} — press the wheel; {RMB} — right.')}
        ${rich('2D: hold {MMB} and drag to move the plan. Release to stop.')}
        ${rich('3D free view: press {A}, then drag empty space with {LMB} to orbit. Drag with {MMB} to pan or {RMB} to zoom.')}
        <p>Scroll the wheel to zoom in 2D or in the free 3D view.</p>
        ${rich('Camera View locks the shot. Turn it off to move freely in 3D; use {C} to pick another camera.')}
        ${rich('Hover over a view and press {Alt+W} to expand it. Press again to return to both views.')}
      </details>
      <details open>
        <summary>Shortcuts</summary>
        <dl>
          ${shortcut('A / W / R', '<span>Select</span> / <span>Move</span> / <span>Rotate</span>')}
          ${shortcut('S', 'Toggle snapping')}
          ${shortcut('Z', 'Fit the selected object; with nothing selected, fit the whole scene.')}
          ${shortcut('Alt + W', 'Expand the view under the pointer')}
          ${shortcut('C', 'Open or close the camera list')}
          ${shortcut('Enter', 'Finish the path, choose a side with the cursor, then confirm')}
          ${shortcut('E', 'Save and close')}
          ${shortcut('Ctrl + Z / Y', '<span>Undo</span> / <span>Redo</span>')}
          ${shortcut('Ctrl + Z', 'Remove the last path point')}
          ${shortcut('Esc', 'Cancel object placement')}
          ${shortcut('Delete', 'Delete the selected object')}
          ${shortcut('Esc', 'Close the menu, cancel the action or clear selection')}
        </dl>
        ${rich('Hover over the view before using {Z} or {Alt+W}. Shortcuts work when you are not typing. On Mac, use {Cmd} instead of {Ctrl}.')}
      </details>
      <details>
        <summary>Good to know</summary>
        <p>Select an object to change its size or height. All sizes are in mm.</p>
        ${rich('Kitchen, wardrobe and sideboard: click along the wall with {LMB}, press {Enter}, choose the front side and click {LMB}.')}
      </details>
    </div>`;
}

export function attachRoomInfo(page, tabs) {
    // Copy the actual tab glyphs, including the non-Studio SVG variant.
    const modes = [...tabs.querySelectorAll('[role="tab"]')].map(button => ({
        mode: button.dataset.rpPanelMode,
        label: sourceAttribute(button, 'aria-label'),
        icon: button.querySelector('svg, i')?.outerHTML || '',
    }));
    page.innerHTML = roomInfoMarkup(modes);
    let disposed = false;
    const refresh = () => {
        if (disposed) return;
        for (const node of page.querySelectorAll('[data-rp-info-text]')) node.innerHTML = keyText(node.dataset.rpInfoText);
    };
    const unsubscribe = onLanguageChange(refresh);
    languageReady.then(refresh);
    return () => { disposed = true; unsubscribe(); };
}
