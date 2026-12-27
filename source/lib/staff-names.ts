import type defaults from './defaults';

type Config = typeof defaults;
type Staff = Config['staff'];

export function nextStaffName(staff: Staff) {
  const taken = new Set(staff.map(person => person.name.trim()));
  let number = staff.length + 1;
  while (taken.has('職員' + number)) number++;
  return '職員' + number;
}

export function nameWarning(staff: Staff, index: number, value: string) {
  const name = value.trim();
  if (!name) return '氏名を入力';
  if (staff.some((person, i) => i !== index && person.name.trim() === name)) {
    return '氏名が重複';
  }
  return '';
}

export function renameStaff(cfg: Config, index: number, value: string) {
  const oldName = cfg.staff[index].name;
  const name = value.trim();
  if (name === oldName || nameWarning(cfg.staff, index, name)) return;

  // Older backups may contain duplicate names. Keep shared references with the remaining name.
  const ambiguous = nameWarning(cfg.staff, index, oldName);
  cfg.staff[index].name = name;
  if (ambiguous) return;

  for (const entries of Object.values(cfg.rosterLocks ?? {})) {
    for (const entry of entries) {
      if (entry.name === oldName) entry.name = name;
    }
  }
  for (const entry of [...cfg.specialRestOrigins ?? [], ...cfg.extraRaw]) {
    if (entry.name?.trim() && entry.name === oldName) entry.name = name;
  }
}
