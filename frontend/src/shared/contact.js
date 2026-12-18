export function validEmail(value) {
  return typeof value === 'string' && /^[^\s@:,;<>]+@[^\s@:,;<>]+\.[^\s@:,;<>]+$/.test(value.trim())
}

export function validPhone(value) {
  return typeof value === 'string' && /^\+?[\d ().-]+$/.test(value.trim())
    && /^\d{7,15}$/.test(value.replace(/\D/g, ''))
}

export const phoneMessage = 'Enter a phone number with 7 to 15 digits.'
