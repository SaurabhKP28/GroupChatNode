const jwt = require('jsonwebtoken');

// Middleware to protect HTML routes (must login every time)
const protectRoute = (req, res, next) => {
    // Get token only from Authorization header
    const token = req.headers.authorization?.split(' ')[1];

    // If no token, redirect to login
    if (!token) {
        return res.redirect('/login.html');
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        // Invalid or expired token, redirect to login
        return res.redirect('/login.html');
    }
};

module.exports = {
    protectRoute
};
