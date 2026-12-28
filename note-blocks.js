// Inline media and checkboxes are stored as short markers in the note text.
// The original files remain in the note's attachments.
const NOTE_CARET = '\u200b';
function noteMarkersToText(html) {
  return String(html || '').replace(/\[\[media:[a-zA-Z0-9_-]+(?::\d{1,3}(?::(?:inline|left|center|right|around):[01](?::([^:\]]*):([^\]]*))?)?)?\]\]|\[\[check:[01]\]\]/g, (_, left, right) => {
    try { return decodeURIComponent(left || '') + ' ' + decodeURIComponent(right || ''); }
    catch { return ''; }
  });
}
function placeCaretAfterNoteBlock(block) {
  const editor = document.querySelector('#rich-editor');
  if (!editor || !editor.contains(block)) return null;
  let text = block.nextSibling;
  if (text?.nodeType !== Node.TEXT_NODE || !text.textContent.startsWith(NOTE_CARET)) {
    text = document.createTextNode(NOTE_CARET);
    block.after(text);
  }
  editor.focus();
  const range = document.createRange();
  range.setStart(text, 1);
  range.collapse(true);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  return range.cloneRange();
}

function insertNoteBlockAtRange(editor, block, savedRange) {
  let range = savedRange;
  if (!range || !editor.contains(range.startContainer) || !editor.contains(range.endContainer)) {
    range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
  }
  range.deleteContents();
  range.insertNode(block);
  return placeCaretAfterNoteBlock(block);
}
function openNotePhoto(file) {
  const viewer = document.createElement('dialog');
  viewer.className = 'note-lightbox';
  const stage = document.createElement('div');
  stage.className = 'note-lightbox-stage';
  const image = document.createElement('img');
  image.src = file.data;
  image.alt = file.name;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'note-lightbox-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Закрыть фото');
  close.onclick = () => viewer.close();
  let zoomed = false;
  const toggle = () => {
    zoomed = !zoomed;
    stage.classList.toggle('zoomed', zoomed);
  };
  image.ondblclick = toggle;
  let lastTap = 0;
  image.addEventListener('touchend', event => {
    const now = Date.now();
    if (now - lastTap < 300) {
      event.preventDefault();
      toggle();
      lastTap = 0;
    } else lastTap = now;
  }, { passive: false });
  stage.onclick = event => { if (event.target === stage) viewer.close(); };
  stage.append(image);
  viewer.append(stage, close);
  viewer.onclose = () => viewer.remove();
  document.body.append(viewer);
  viewer.showModal();
}

function configureNotePhoto(block, image, file) {
  block.classList.add('note-photo');
  block.dataset.width = '30';
  block.dataset.align = 'around';
  image.alt = file.name;
  image.onclick = () => openNotePhoto(file);
  const picture = document.createElement('span');
  picture.className = 'note-photo-picture';
  picture.append(image);
  const sideText = side => {
    const text = document.createElement('span');
    text.className = 'note-photo-side note-photo-side-' + side;
    text.contentEditable = 'true';
    text.setAttribute('role', 'textbox');
    text.setAttribute('aria-label', side === 'left' ? 'Текст слева от фото' : 'Текст справа от фото');
    text.dataset.placeholder = side === 'left' ? 'Текст слева' : 'Текст справа';
    text.oninput = () => markDirty();
    return text;
  };
  const leftText = sideText('left');
  const rightText = sideText('right');
  block.append(leftText, picture, rightText);
  const menuButton = document.createElement('button');
  menuButton.type = 'button';
  menuButton.className = 'note-photo-menu-button';
  menuButton.textContent = '⋯ Фото';
  menuButton.setAttribute('aria-label', 'Настройки фото');
  const menu = document.createElement('span');
  menu.className = 'note-photo-menu';
  menu.hidden = true;
  let menuDialog;
  const outsideMenu = event => {
    if (!menu.contains(event.target) && event.target !== menuButton) closeMenu();
  };
  const closeMenu = () => {
    menuDialog?.removeEventListener('click', outsideMenu);
    menuDialog?.removeEventListener('close', closeMenu);
    menuDialog = null;
    menu.hidden = true;
    block.append(menu);
  };
  menuButton.onclick = () => {
    if (!menu.hidden) { closeMenu(); return; }
    const dialog = block.closest('dialog');
    if (!dialog) return;
    dialog.append(menu);
    menu.hidden = false;
    const anchor = menuButton.getBoundingClientRect();
    const bounds = dialog.getBoundingClientRect();
    menu.style.position = 'fixed';
    menu.style.top = Math.max(bounds.top + 8, Math.min(anchor.bottom + 5, bounds.bottom - menu.offsetHeight - 8)) + 'px';
    menu.style.left = Math.max(bounds.left + 8, Math.min(anchor.right - menu.offsetWidth, bounds.right - menu.offsetWidth - 8)) + 'px';
    menu.style.right = 'auto';
    menuDialog = dialog;
    dialog.addEventListener('close', closeMenu);
    dialog.addEventListener('click', outsideMenu);
  };
  const option = (label, action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = action;
    menu.append(button);
  };
  for (const [label, align] of [['Текст с двух сторон','around'], ['В строке','inline'], ['Слева','left'], ['По центру','center'], ['Справа','right']]) {
    option(label, () => {
      block.dataset.align = align;
      if (align === 'inline' && Number(block.dataset.width) > 60) block.dataset.width = '30';
      if (align === 'around' && Number(block.dataset.width) > 55) block.dataset.width = '30';
      if ((align === 'left' || align === 'right') && Number(block.dataset.width) > 65) block.dataset.width = '45';
      applyNotePhotoLayout(block);
      closeMenu();
      if (align === 'around') leftText.focus();
      markDirty();
    });
  }
  option('Писать после фото', () => {
    block.dataset.align = 'inline';
    applyNotePhotoLayout(block);
    closeMenu();
    placeCaretAfterNoteBlock(block);
    markDirty();
  });
  const frame = document.createElement('button');
  frame.type = 'button';
  frame.textContent = 'Тонкая рамка';
  frame.setAttribute('aria-pressed', String(block.dataset.frame === '1'));
  frame.onclick = () => {
    block.dataset.frame = block.dataset.frame === '1' ? '0' : '1';
    frame.setAttribute('aria-pressed', String(block.dataset.frame === '1'));
    applyNotePhotoLayout(block);
    markDirty();
  };
  menu.append(frame);
  const move = document.createElement('button');
  move.type = 'button';
  move.className = 'note-drag-handle';
  move.textContent = '⠿ Переместить';
  move.onpointerdown = event => {
    event.preventDefault();
    move.setPointerCapture(event.pointerId);
    block.classList.add('note-dragging');
  };
  move.onpointerup = event => {
    if (!block.classList.contains('note-dragging')) return;
    block.classList.remove('note-dragging');
    closeMenu();
    const editor = document.querySelector('#rich-editor');
    const target = document.elementFromPoint(event.clientX, event.clientY);
    let range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (!range && document.caretPositionFromPoint) {
      const position = document.caretPositionFromPoint(event.clientX, event.clientY);
      if (position) {
        range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.collapse(true);
      }
    }
    if (editor && target && editor.contains(target) && !block.contains(target) &&
        range && editor.contains(range.startContainer) && !block.contains(range.startContainer)) {
      range.insertNode(block);
      markDirty();
    }
  };
  move.onpointermove = event => {
    if (!block.classList.contains('note-dragging')) return;
    const editor = document.querySelector('#rich-editor');
    if (!editor) return;
    const bounds = editor.getBoundingClientRect();
    if (event.clientY < bounds.top + 35) editor.scrollTop -= 12;
    else if (event.clientY > bounds.bottom - 35) editor.scrollTop += 12;
  };
  move.onpointercancel = () => { block.classList.remove('note-dragging'); closeMenu(); };
  menu.append(move);
  option('Удалить фото', () => {
    closeMenu();
    formFiles = formFiles.filter(item => item.id !== file.id);
    block.remove();
    renderFormFiles();
    markDirty();
  });
  const resize = document.createElement('button');
  resize.type = 'button';
  resize.className = 'note-photo-resize';
  resize.setAttribute('aria-label', 'Изменить размер фото');
  resize.onpointerdown = event => {
    event.preventDefault();
    const editor = document.querySelector('#rich-editor');
    if (!editor) return;
    const startX = event.clientX;
    const startWidth = picture.getBoundingClientRect().width;
    const available = editor.clientWidth - 26;
    resize.setPointerCapture(event.pointerId);
    resize.onpointermove = moveEvent => {
      const direction = block.dataset.align === 'right' ? -1 : 1;
      const width = Math.round((startWidth + direction * (moveEvent.clientX - startX)) / available * 100);
      block.dataset.width = String(Math.max(20, Math.min(100, width)));
      applyNotePhotoLayout(block);
      markDirty();
    };
    resize.onpointerup = resize.onpointercancel = () => { resize.onpointermove = null; };
  };
  picture.append(menuButton, menu, resize);
  applyNotePhotoLayout(block);
}

function applyNotePhotoLayout(block) {
  const width = Math.max(20, Math.min(100, Number(block.dataset.width) || 100));
  const around = block.dataset.align === 'around';
  block.style.width = around ? '100%' : width + '%';
  block.style.setProperty('--note-photo-width', Math.min(70, width) + '%');
  block.classList.toggle('note-photo-around', around);
  block.classList.toggle('note-photo-inline', block.dataset.align === 'inline');
  block.classList.toggle('note-photo-left', block.dataset.align === 'left');
  block.classList.toggle('note-photo-right', block.dataset.align === 'right');
  block.classList.toggle('note-photo-framed', block.dataset.frame === '1');
}
function noteMediaBlock(file) {
  const block = document.createElement('span');
  block.className = 'note-media-block';
  block.contentEditable = 'false';
  block.dataset.noteFile = file.id;
  const kind = fileKind(file);
  if (kind === 'image' || kind === 'audio' || kind === 'video') {
    const media = document.createElement(kind === 'image' ? 'img' : kind);
    media.src = file.data;
    if (kind === 'image') {
      configureNotePhoto(block, media, file);
    } else { media.controls = true; block.prepend(media); }
  } else {
    const label = document.createElement('span');
    label.textContent = file.name;
    block.append(label);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'note-media-remove';
  remove.textContent = 'Убрать из текста';
  remove.onclick = () => {
    formFiles = formFiles.filter(item => item.id !== file.id);
    block.remove();
    renderFormFiles();
    markDirty();
  };
  block.append(remove);
  return block;
}

function noteCheck(checked = false) {
  const wrapper = document.createElement('span');
  wrapper.className = 'note-check';
  wrapper.contentEditable = 'false';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.setAttribute('aria-label', 'Отметить пункт');
  input.onchange = () => markDirty();
  wrapper.append(input);
  return wrapper;
}

function serializeNoteEditor(editor) {
  const copy = editor.cloneNode(true);
  const originalChecks = editor.querySelectorAll('.note-check input');
  copy.querySelectorAll('.note-check').forEach((node, index) => {
    node.replaceWith(document.createTextNode('[[check:' + (originalChecks[index]?.checked ? '1' : '0') + ']]'));
  });
  copy.querySelectorAll('[data-note-file]').forEach(node => {
    const width = node.dataset.width;
    const left = node.querySelector('.note-photo-side-left')?.innerHTML || '';
    const right = node.querySelector('.note-photo-side-right')?.innerHTML || '';
    const sides = left || right ? ':' + encodeURIComponent(left) + ':' + encodeURIComponent(right) : '';
    const layout = width ? ':' + width + ':' + (node.dataset.align || 'center') + ':' + (node.dataset.frame || '0') + sides : '';
    node.replaceWith(document.createTextNode('[[media:' + node.dataset.noteFile + layout + ']]'));
  });
  return copy.innerHTML.replaceAll(NOTE_CARET, '');
}

function prepareNoteEditor() {
  const editor = document.querySelector('#rich-editor');
  const toolbar = document.querySelector('.editor-toolbar');
  if (!editor || !toolbar) return;
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.textContent;
    const pattern = /\[\[(?:check:([01])|media:([a-zA-Z0-9_-]+)(?::(\d{1,3})(?::(inline|left|center|right|around):([01])(?::([^:\]]*):([^\]]*))?)?)?)\]\]/g;
    let match, position = 0;
    const fragment = document.createDocumentFragment();
    while ((match = pattern.exec(text))) {
      fragment.append(document.createTextNode(text.slice(position, match.index)));
      const file = match[2] && formFiles.find(item => item.id === match[2]);
      if (file) {
        const block = noteMediaBlock(file);
        if (match[3] && block.dataset.width) {
          const width = Math.max(20, Math.min(100, Number(match[3])));
          block.dataset.width = String(width);
          block.dataset.align = match[4] || 'center';
          block.dataset.frame = match[5] || '0';
          if (match[6] !== undefined) {
            try {
              block.querySelector('.note-photo-side-left').innerHTML = sanitize(decodeURIComponent(match[6]));
              block.querySelector('.note-photo-side-right').innerHTML = sanitize(decodeURIComponent(match[7] || ''));
            } catch { /* Keep the photo if its side text cannot be read. */ }
          }
          applyNotePhotoLayout(block);
        }
        fragment.append(block, document.createTextNode(NOTE_CARET));
      } else fragment.append(match[1] !== undefined ? noteCheck(match[1] === '1') : document.createTextNode(match[0]));
      position = pattern.lastIndex;
    }
    if (position) {
      fragment.append(document.createTextNode(text.slice(position)));
      node.replaceWith(fragment);
    }
  }
  // Show older attachments in the note too, until the user chooses their position.
  const placed = new Set([...editor.querySelectorAll('[data-note-file]')].map(node => node.dataset.noteFile));
  for (const file of formFiles) {
    if (!placed.has(file.id) && ['image','audio','video'].includes(fileKind(file))) {
      editor.append(document.createElement('br'), noteMediaBlock(file), document.createElement('br'));
    }
  }
  const addButton = (label, action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onmousedown = event => event.preventDefault();
    button.onclick = action;
    toolbar.append(button);
  };
  const insert = block => {
    editor.focus();
    document.execCommand('insertHTML', false, block.outerHTML + '&nbsp;');
    // Rebuild inserted controls so their event handlers are attached.
    const checks = editor.querySelectorAll('.note-check');
    checks.forEach(node => {
      const input = node.querySelector('input');
      if (input) input.onchange = () => markDirty();
    });
    markDirty();
  };
  addButton('☑ Пункт', () => insert(noteCheck()));
  const picker = document.querySelector('#attachment-input');
  if (!picker) return;
  picker.hidden = true;
  const attachmentLabel = document.querySelector('label[for="attachment-input"]');
  if (attachmentLabel) attachmentLabel.hidden = true;
  let range;
  addButton('＋ Вложение', () => {
    const selection = window.getSelection();
    range = selection?.rangeCount && editor.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
    picker.click();
  });
  picker.onchange = async () => {
    const previous = new Set(formFiles.map(file => file.id));
    await readFiles({ target: { files: [...picker.files] } });
    if (!editor.isConnected) return;
    for (const file of formFiles.filter(item => !previous.has(item.id))) {
      range = insertNoteBlockAtRange(editor, noteMediaBlock(file), range);
    }
    picker.value = '';
    markDirty();
  };
}
