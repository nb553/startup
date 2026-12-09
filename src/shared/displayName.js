export function displayEmailName(value) {
  const text = String(value || '').trim();
  const at = text.indexOf('@');
  return (at >= 0 ? text.slice(0, at) : text) || 'Household member';
}

export function displayMemberName(email, fullName) {
  const name = String(fullName || '').trim();
  if (!name || name.toLowerCase() === String(email || '').trim().toLowerCase()) {
    return displayEmailName(email);
  }
  return name;
}

export function formatProfileTerm(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/(^|[\s/-])([a-z])/g, (_match, prefix, letter) => `${prefix}${letter.toUpperCase()}`);
}

export function formatProfileTerms(values) {
  return (values || []).map(formatProfileTerm);
}
