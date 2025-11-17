const API_BASE_URL = 'http://localhost:3000/api';

// Helper function to show error messages
function showError(message) {
    const errorElement = document.getElementById('error-message');
    if (errorElement) {
        errorElement.textContent = message;
        errorElement.style.display = 'block';
        setTimeout(() => {
            errorElement.style.display = 'none';
        }, 5000);
    }
}

// Helper function to show success messages
function showMessage(message) {
    const messageElement = document.getElementById('message');
    if (messageElement) {
        messageElement.textContent = message;
        messageElement.style.display = 'block';
        setTimeout(() => {
            messageElement.style.display = 'none';
        }, 5000);
    }
}

// Validate token by making a test API call
async function validateToken(token) {
    try {
        // Set token in cookie for server-side route protection
        document.cookie = `token=${token}; path=/; max-age=${7 * 24 * 60 * 60}; SameSite=Strict`;
        
        const response = await fetch(`${API_BASE_URL}/groups/user-groups`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        if (response.status === 401) {
            const data = await response.json();
            if (data.code === 'TOKEN_EXPIRED' || data.code === 'INVALID_TOKEN') {
                // Clear cookie on invalid token
                document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
                return false;
            }
        }
        
        return response.ok;
    } catch (error) {
        console.error('Token validation error:', error);
        // Clear cookie on error
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
        return false;
    }
}

// Check if user is already logged in
async function checkAuthStatus() {
    const token = localStorage.getItem('token');
    const currentPage = window.location.pathname;
    
    console.log('Current page:', currentPage);
    console.log('Token exists:', !!token);

    // If no token, handle accordingly
    if (!token) {
        console.log('No token found');
        // If trying to access chat without token, redirect to login
        if (currentPage.includes('chat.html')) {
            console.log('Redirecting to login - no token');
            window.location.href = '/login.html';
            return;
        }
        // Otherwise, stay on current page (signup/login/welcome)
        return;
    }

    // If token exists, validate it
    console.log('Validating token...');
    const isValidToken = await validateToken(token);
    
    if (!isValidToken) {
        console.log('Invalid token, clearing storage');
        // Clear invalid token
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        // Clear cookie
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
        
        // If on chat page with invalid token, redirect to login
        if (currentPage.includes('chat.html')) {
            console.log('Redirecting to login - invalid token');
            window.location.href = '/login.html';
            return;
        }
        // Otherwise, stay on current page
        return;
    }

    // Token is valid
    console.log('Token is valid');
    
    // If user has valid token and is on welcome/login/signup page, redirect to chat
    if (currentPage === '/' || 
        currentPage.includes('index.html') || 
        currentPage.includes('login.html') || 
        currentPage.includes('signup.html')) {
        console.log('Redirecting to chat.html - valid token');
        window.location.href = '/chat.html';
        return;
    }
}

// Initialize auth functionality
document.addEventListener('DOMContentLoaded', () => {
    checkAuthStatus();

    // Signup form handler
    const signupForm = document.getElementById('signup-form');
    if (signupForm) {
        signupForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const name = document.getElementById('name').value.trim();
            const email = document.getElementById('email').value.trim();
            const password = document.getElementById('password').value;
            const mobile = document.getElementById('mobile').value.trim();

            if (!name || !email || !password || !mobile) {
                showError('All fields are required');
                return;
            }

            // Basic email validation
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) {
                showError('Please enter a valid email address');
                return;
            }

            // Basic mobile validation (10 digits)
            const mobileRegex = /^[0-9]{10}$/;
            if (!mobileRegex.test(mobile)) {
                showError('Please enter a valid 10-digit mobile number');
                return;
            }

            // Password validation
            if (password.length < 6) {
                showError('Password must be at least 6 characters long');
                return;
            }

            const userData = {
                name: name,
                email: email,
                password: password,
                mobile: mobile
            };

            try {
                console.log('Sending signup request...');
                const response = await fetch(`${API_BASE_URL}/auth/signup`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(userData)
                });

                const data = await response.json();
                console.log('Signup response:', data);

                if (response.ok) {
                    // Clear any existing token to prevent auto-redirect
                    localStorage.removeItem('token');
                    localStorage.removeItem('user');
                    
                    alert('Signup successful! Please login with your credentials.');
                    // Redirect to login page
                    window.location.href = '/login.html';
                } else {
                    showError(data.error || 'Signup failed');
                }
            } catch (error) {
                console.error('Signup error:', error);
                showError('Network error. Please try again.');
            }
        });
    }

    // Login form handler
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const email = document.getElementById('email').value.trim();
            const password = document.getElementById('password').value;

            if (!email || !password) {
                showError('Please enter both email and password');
                return;
            }

            const loginData = {
                email: email,
                password: password
            };

            try {
                console.log('Sending login request...');
                const response = await fetch(`${API_BASE_URL}/auth/login`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(loginData)
                });

                const data = await response.json();
                console.log('Login response:', data);

                if (response.ok) {
                    // Store token and user data
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('user', JSON.stringify(data.user));
                    
                    // Set secure cookie for server-side protection
                    document.cookie = `token=${data.token}; path=/; max-age=${60 * 60}; SameSite=Strict`;
                    
                    console.log('Login successful, redirecting to chat...');
                    // Redirect to chat page
                    window.location.href = '/chat.html';
                } else {
                    showError(data.error || 'Login failed');
                }
            } catch (error) {
                console.error('Login error:', error);
                showError('Network error. Please try again.');
            }
        });
    }

    // Forgot password link handler
    const forgotPasswordLink = document.getElementById('forgot-password-link');
    if (forgotPasswordLink) {
        forgotPasswordLink.addEventListener('click', (e) => {
            e.preventDefault();
            document.getElementById('forgot-password-modal').style.display = 'block';
        });
    }

    // Forgot password form handler
    const forgotPasswordForm = document.getElementById('forgot-password-form');
    if (forgotPasswordForm) {
        forgotPasswordForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const email = document.getElementById('forgot-email').value.trim();

            if (!email) {
                showForgotError('Please enter your email address');
                return;
            }

            try {
                const response = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ email })
                });

                const data = await response.json();

                if (response.ok) {
                    showForgotSuccess('Password reset link sent to your email!');
                    document.getElementById('forgot-password-form').reset();
                } else {
                    showForgotError(data.error || 'Failed to send reset email');
                }
            } catch (error) {
                console.error('Forgot password error:', error);
                showForgotError('Network error. Please try again.');
            }
        });
    }

    // Modal close functionality
    const modal = document.getElementById('forgot-password-modal');
    const closeBtn = document.querySelector('.close');
    
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            modal.style.display = 'none';
        });
    }

    window.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.style.display = 'none';
        }
    });
});

// Helper function for forgot password errors
function showForgotError(message) {
    const errorElement = document.getElementById('forgot-error');
    if (errorElement) {
        errorElement.textContent = message;
        errorElement.style.display = 'block';
        setTimeout(() => {
            errorElement.style.display = 'none';
        }, 5000);
    }
}

// Helper function for forgot password success
function showForgotSuccess(message) {
    const successElement = document.getElementById('forgot-success');
    if (successElement) {
        successElement.textContent = message;
        successElement.style.display = 'block';
        setTimeout(() => {
            successElement.style.display = 'none';
        }, 5000);
    }
}