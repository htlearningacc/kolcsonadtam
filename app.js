import { history, isOverdue, localDay, outstanding } from './logic.js';
import { createStore } from './storage.js';

const FIELD_NAMES = {
  thing: 'a tárgy',
  borrower: 'a név',
  lentOn: 'érvényes, nem jövőbeli dátum',
  lentAfterReturn: 'a dátum a visszakapás napja utáni',
};

const FAILURES = {
  write: 'Nem sikerült menteni: a böngésző tárhelye megtelt vagy le van tiltva. A beírt adat megmaradt.',
  missing: 'Ez a tétel már nincs a nyilvántartásban.',
  unreadable: 'A tárolt nyilvántartás nem olvasható. Az alkalmazás nem írja felül; a „Mentés fájlba” gombbal lementheted.',
  badFile: 'Ez a fájl nem a nyilvántartó mentése, vagy sérült. A lista nem változott.',
};

function message(result) {
  if (result.reason !== 'invalid') return FAILURES[result.reason];
  return `Hiányzik vagy hibás: ${result.invalid.map((field) => FIELD_NAMES[field]).join(', ')}.`;
}

export function createController({ store, view, today }) {
  // Shows the outcome of a write; returns whether it succeeded.
  function apply(result) {
    if (!result.ok) {
      view.showError(message(result));
      return false;
    }
    view.showError('');
    view.showList(result.items);
    return true;
  }

  function refresh() {
    const result = store.load();
    if (!result.ok) view.showError(message(result));
    view.showList(result.items);
  }

  function submit({ id, ...input }, { dateIncomplete = false } = {}) {
    if (dateIncomplete) {
      view.showError(message({ reason: 'invalid', invalid: ['lentOn'] }));
      return;
    }
    const result = id ? store.update(id, input, today()) : store.add(input, today());
    if (apply(result)) view.resetForm();
  }

  const markReturned = (id) => apply(store.markReturned(id, today()));
  const reopen = (id) => apply(store.reopen(id));

  function remove(id) {
    if (!view.confirm('Biztosan törlöd ezt a tételt?')) return;
    if (apply(store.remove(id)) && view.editingId() === id) view.resetForm();
  }

  function restore(text) {
    const items = store.readBackup(text);
    if (!items) {
      view.showError(FAILURES.badFile);
      return;
    }
    const current = store.load();
    if (!current.ok) {
      view.showError(message(current));
      return;
    }
    const question = `A mostani lista (${current.items.length} tétel) helyére a fájl tartalma kerül (${items.length} tétel). Folytatod?`;
    if (current.items.length && !view.confirm(question)) return;
    if (apply(store.replace(items))) view.resetForm();
  }

  return { refresh, submit, markReturned, reopen, remove, restore };
}

export function domView(document, today, actions, confirm) {
  const form = document.querySelector('#loan-form');
  const save = document.querySelector('#save');
  const cancel = document.querySelector('#cancel');
  const error = document.querySelector('#error');
  const list = document.querySelector('#loans');
  const nothingOut = document.querySelector('#nothing-out');
  const past = document.querySelector('#history');

  // Set when the owner chose a date (or the form shows an item's own date).
  let dateChosen = false;
  form.elements.lentOn.addEventListener('input', () => { dateChosen = true; });

  function syncDay() {
    // Writing max or value wipes a half-typed date: leave it for the save to refuse.
    if (form.elements.lentOn.validity?.badInput) return;
    form.elements.lentOn.max = today();
    if (!dateChosen) form.elements.lentOn.value = today();
  }

  function resetForm() {
    form.reset();
    // reset() leaves a hidden input as the script set it.
    form.elements.id.value = '';
    // Clears a half-typed date too, which would otherwise keep syncDay out.
    form.elements.lentOn.value = '';
    dateChosen = false;
    syncDay();
    save.textContent = 'Felírom';
    cancel.hidden = true;
    form.elements.thing.focus();
  }

  function fillForm(item) {
    dateChosen = true;
    for (const field of ['id', 'thing', 'borrower', 'lentOn']) form.elements[field].value = item[field];
    save.textContent = 'Javítás mentése';
    cancel.hidden = false;
    form.elements.thing.focus();
  }

  function button(text, onClick) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.addEventListener('click', onClick);
    return element;
  }

  function row(text, buttons) {
    const element = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = text;
    element.append(label, ...buttons);
    return element;
  }

  const editButtons = (item) => [
    button('Javítás', () => fillForm(item)),
    button('Törlés', () => actions.remove(item.id)),
  ];

  function openRow(item) {
    const old = isOverdue(item, today());
    const element = row(
      `${old ? 'Régóta kint: ' : ''}${item.thing} — ${item.borrower}, ${item.lentOn}`,
      [button('Visszakaptam', () => actions.markReturned(item.id)), ...editButtons(item)],
    );
    element.className = old ? 'overdue' : '';
    return element;
  }

  const pastRow = (item) => row(
    `${item.thing} — ${item.borrower}, ${item.lentOn} → ${item.returnedOn}`,
    [button('Mégsem kaptam vissza', () => actions.reopen(item.id)), ...editButtons(item)],
  );

  return {
    form,
    cancel,
    resetForm,
    syncDay,
    dateIncomplete: () => Boolean(form.elements.lentOn.validity?.badInput) || form.elements.lentOn.value === '',
    editingId: () => form.elements.id.value,
    confirm,
    showError(text) {
      error.textContent = text;
    },
    showList(items) {
      const out = outstanding(items);
      list.replaceChildren(...out.map(openRow));
      nothingOut.hidden = out.length > 0;
      past.replaceChildren(...history(items).map(pastRow));
    },
  };
}

function offerDownload(window, text, name) {
  const { document, URL, Blob } = window;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

export function start(window, today = () => localDay(new Date())) {
  const { document, navigator, FormData } = window;
  // Reading `localStorage` itself throws when the browser blocks storage.
  const backend = {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
  };
  const store = createStore(backend);
  let controller;
  const view = domView(document, today, {
    markReturned: (id) => controller.markReturned(id),
    reopen: (id) => controller.reopen(id),
    remove: (id) => controller.remove(id),
  }, (question) => window.confirm(question));
  controller = createController({ store, view, today });

  view.form.addEventListener('submit', (event) => {
    event.preventDefault();
    // Refreshes an untouched date after midnight; a half-typed one is left alone.
    view.syncDay();
    controller.submit(Object.fromEntries(new FormData(view.form)), { dateIncomplete: view.dateIncomplete() });
  });
  view.cancel.addEventListener('click', () => {
    view.showError('');
    view.resetForm();
  });
  // Coming back to an open page: the day may have changed since.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    view.syncDay();
    controller.refresh();
  });

  document.querySelector('#backup').addEventListener('click', () => {
    try {
      offerDownload(window, store.backup(), `kolcsonadtam-${today()}.json`);
    } catch (error) {
      console.error('Backup failed', error);
      view.showError('Nem sikerült a mentés fájlba.');
    }
  });

  const file = document.querySelector('#restore');
  file.addEventListener('change', async () => {
    const [chosen] = file.files;
    if (!chosen) return;
    try {
      controller.restore(await chosen.text());
    } catch (error) {
      console.error('Reading the file failed', error);
      view.showError('Nem sikerült beolvasni a fájlt.');
    }
    file.value = '';
  });

  view.resetForm();
  controller.refresh();

  if (navigator && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js')
      .catch((error) => console.error('Offline layer could not be registered', error));
  }
}

if (typeof document !== 'undefined') start(window);
