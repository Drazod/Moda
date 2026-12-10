import { showCartNotice } from '../../context/CartContext';
import { transactionDateTime } from '../../utils/deliveryStatus';

export function tradeNotice(message) {
  showCartNotice({ name: 'Marketplace · Trading' }, message);
}

export function tradeDate(value) {
  if (!value) return '—';
  const { date, time } = transactionDateTime(value);
  return time ? `${date} · ${time}` : date;
}

export function tradeDialog(message, { input = false } = {}) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'm-auto w-[min(90vw,26rem)] rounded-2xl border border-[#d9ccb3] bg-[#fffaf1] p-5 text-[#434237] shadow-xl backdrop:bg-[#434237]/40';
    const form = document.createElement('form');
    form.method = 'dialog';
    const label = document.createElement('label');
    label.className = 'block font-medium';
    label.textContent = message;
    form.append(label);
    const field = document.createElement('textarea');
    if (input) {
      field.className = 'mt-3 block w-full resize-none rounded-lg border border-[#d9ccb3] p-2';
      field.rows = 3;
      field.maxLength = 1000;
      label.append(field);
    }
    const actions = document.createElement('div');
    actions.className = 'mt-5 flex justify-end gap-2';
    for (const [value, title, colors] of [
      ['cancel', 'Cancel', 'bg-[#e6dac4] hover:bg-[#faf5ea]'],
      ['ok', 'OK', 'bg-[#434237] text-white hover:bg-[#625e50]']
    ]) {
      const button = document.createElement('button');
      button.value = value;
      button.textContent = title;
      button.autofocus = value === 'cancel' && !input;
      button.className = `rounded-lg px-4 py-2 ${colors}`;
      actions.append(button);
    }
    dialog.setAttribute('aria-label', message);
    form.append(actions);
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      const accepted = dialog.returnValue === 'ok';
      dialog.remove();
      resolve(input ? (accepted ? field.value : null) : accepted);
    }, { once: true });
    dialog.showModal();
    if (input) field.focus();
  });
}

export function TradeSelect({ label, value, onChange, options }) {
  return (
    <details className="relative rounded-lg border border-[#d9ccb3] bg-[#fffaf1] text-sm">
      <summary className="cursor-pointer px-3 py-2" aria-label={label}>
        {options.find(([key]) => key === value)?.[1]}
      </summary>
      <div className="absolute z-30 w-full rounded-lg border border-[#d9ccb3] bg-[#fffaf1] p-1 shadow-lg">
        {options.map(([key, title]) => (
          <button key={key} type="button" aria-pressed={key === value}
            className="block w-full rounded px-3 py-2 text-left hover:bg-[#faf5ea] focus-visible:bg-[#faf5ea]"
            onClick={event => {
              const menu = event.currentTarget.closest('details');
              onChange(key);
              menu.open = false;
              menu.querySelector('summary').focus();
            }}>{title}</button>
        ))}
      </div>
    </details>
  );
}
