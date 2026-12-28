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
      block.dataset.width = '100';
      media.style.width = '100%';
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
      const tools = document.createElement('span');
      tools.className = 'note-photo-tools';
      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'note-drag-handle';
      handle.textContent = '⠿ Переместить';
      handle.onpointerdown = event => {
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        block.classList.add('note-dragging');
      };
      handle.onpointerup = event => {
        if (!block.classList.contains('note-dragging')) return;
        block.classList.remove('note-dragging');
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
      handle.onpointermove = event => {
        if (!block.classList.contains('note-dragging')) return;
        const editor = document.querySelector('#rich-editor');
        if (!editor) return;
        const bounds = editor.getBoundingClientRect();
        if (event.clientY < bounds.top + 35) editor.scrollTop -= 12;
        else if (event.clientY > bounds.bottom - 35) editor.scrollTop += 12;
      };
      handle.onpointercancel = () => block.classList.remove('note-dragging');
      const size = document.createElement('input');
      size.type = 'range';
      size.min = '25';
      size.max = '100';
      size.step = '5';
      size.value = '100';
      size.setAttribute('aria-label', 'Размер фотографии');
      size.oninput = () => {
        block.dataset.width = size.value;
        media.style.width = size.value + '%';
        markDirty();
      };
      tools.append(handle, size);
      block.append(tools);
    } else media.controls = true;
    block.prepend(media);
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
    node.replaceWith(document.createTextNode('[[media:' + node.dataset.noteFile + (width ? ':' + width : '') + ']]'));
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
    const pattern = /\[\[(?:check:([01])|media:([a-zA-Z0-9_-]+)(?::(\d{1,3}))?)\]\]/g;
    let match, position = 0;
    const fragment = document.createDocumentFragment();
    while ((match = pattern.exec(text))) {
      fragment.append(document.createTextNode(text.slice(position, match.index)));
      const file = match[2] && formFiles.find(item => item.id === match[2]);
      if (file) {
        const block = noteMediaBlock(file);
        if (match[3] && block.dataset.width) {
          const width = Math.max(25, Math.min(100, Number(match[3])));
          block.dataset.width = String(width);
          block.querySelector('img').style.width = width + '%';
          block.querySelector('input[type=range]').value = String(width);
        }
        fragment.append(block);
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
