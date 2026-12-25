import { api } from './api.js';
import { toast } from './ui.js';

const form = document.getElementById('admin-login-form');
const emailInput = document.getElementById('login-email');
const passwordInput = document.getElementById('login-password');
const toggleBtn = document.getElementById('login-password-toggle');
const submitBtn = document.getElementById('login-submit-btn');
const submitLabel = document.getElementById('login-submit-label');
const alertBox = document.getElementById('login-alert');
const noticeBox = document.getElementById('login-notice');

const params = new URLSearchParams(window.location.search);
if (params.get('expired') === '1' && noticeBox) {
  noticeBox.textContent = 'Your admin session expired after inactivity. Please sign in again.';
  noticeBox.hidden = false;
}

function showError(message) {
  if (!alertBox) return;
  alertBox.textContent = message;
  alertBox.hidden = false;
}

function clearError() {
  if (!alertBox) return;
  alertBox.hidden = true;
  alertBox.textContent = '';
}

// If already signed in, skip the login screen.
api.session().then(() => {
  window.location.replace('/admin');
}).catch(() => {
  // Not signed in (or API unavailable) — stay on login form.
});

if (toggleBtn && passwordInput) {
  toggleBtn.addEventListener('click', () => {
    const showing = passwordInput.type === 'text';
    passwordInput.type = showing ? 'password' : 'text';
    toggleBtn.textContent = showing ? 'Show' : 'Hide';
    toggleBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  });
}

[emailInput, passwordInput].forEach((input) => {
  if (input) input.addEventListener('input', clearError);
});

function setSubmitting(busy) {
  if (!submitBtn) return;
  submitBtn.disabled = busy;
  submitBtn.style.opacity = busy ? '0.78' : '1';
  if (submitLabel) submitLabel.textContent = busy ? 'Signing in…' : 'Sign in to Admin Console';
  const existingSpinner = submitBtn.querySelector('.admin-spinner');
  if (busy && !existingSpinner) {
    const spinner = document.createElement('span');
    spinner.className = 'admin-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    submitBtn.prepend(spinner);
  } else if (!busy && existingSpinner) {
    existingSpinner.remove();
  }
}

if (form) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const email = (emailInput && emailInput.value.trim()) || '';
    const password = (passwordInput && passwordInput.value) || '';

    if (!email || !password) {
      showError('Enter both your admin email and password.');
      (email ? passwordInput : emailInput)?.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showError('Enter a valid email address.');
      emailInput?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await api.login(email, password);
      toast('Signed in. Loading admin console…', 'success', 1800);
      window.location.assign('/admin');
    } catch (err) {
      const message = (err && err.message) || 'Sign in failed. Please try again.';
      showError(message);
      if (passwordInput) {
        passwordInput.value = '';
        passwordInput.focus();
      }
    } finally {
      setSubmitting(false);
    }
  });
}
