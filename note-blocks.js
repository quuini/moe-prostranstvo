// Inline media and checkboxes are stored as short markers in the note text.
// The original files remain in the note's attachments.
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
      media.alt = file.name;
      media.onclick = () => {
        const viewer = document.createElement('dialog');
        viewer.className = 'note-photo-viewer';
        const image = document.createElement('img');
        image.src = file.data;
        image.alt = file.name;
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'secondary';
        close.textContent = 'Закрыть';
        close.onclick = () => viewer.close();
        viewer.append(close, image);
        viewer.onclose = () => viewer.remove();
        document.body.append(viewer);
        viewer.showModal();
      };
    } else media.controls = true;
    block.append(media);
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
    node.replaceWith(document.createTextNode('[[media:' + node.dataset.noteFile + ']]'));
  });
  return copy.innerHTML;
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
    const pattern = /\[\[(?:check:([01])|media:([a-zA-Z0-9_-]+))\]\]/g;
    let match, position = 0;
    const fragment = document.createDocumentFragment();
    while ((match = pattern.exec(text))) {
      fragment.append(document.createTextNode(text.slice(position, match.index)));
      const file = match[2] && formFiles.find(item => item.id === match[2]);
      fragment.append(match[1] !== undefined ? noteCheck(match[1] === '1') : file ? noteMediaBlock(file) : document.createTextNode(match[0]));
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
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = 'image/*,audio/*,video/*';
  picker.multiple = true;
  picker.hidden = true;
  toolbar.append(picker);
  let range;
  addButton('＋ Фото / музыка', () => {
    const selection = window.getSelection();
    range = selection?.rangeCount && editor.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
    picker.click();
  });
  picker.onchange = async () => {
    const previous = new Set(formFiles.map(file => file.id));
    await readFiles({ target: picker });
    if (!editor.isConnected) return;
    for (const file of formFiles.filter(item => !previous.has(item.id))) {
      editor.focus();
      if (range) {
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
      const block = noteMediaBlock(file);
      // Insert a marker first, then replace it with a live media control.
      const marker = document.createTextNode('[[media:' + file.id + ']]');
      document.execCommand('insertText', false, marker.textContent);
      const selection = window.getSelection();
      if (selection?.rangeCount) range = selection.getRangeAt(0).cloneRange();
      const textWalker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let found;
      while (textWalker.nextNode()) if (textWalker.currentNode.textContent.includes(marker.textContent)) found = textWalker.currentNode;
      if (found) {
        const parts = found.textContent.split(marker.textContent);
        found.replaceWith(document.createTextNode(parts.shift()), block, document.createTextNode(parts.join(marker.textContent)));
      }
    }
    picker.value = '';
    markDirty();
  };
}
