# Group Chat Application 🚀

A feature-rich, real-time group chat web application built with **Node.js**, **Express**, **Socket.IO**, **MySQL**, and **Sequelize**. This application supports multi-user group chat rooms, real-time messaging, file/media attachment sharing, user authentication (JWT & bcrypt), password reset via email, and automated message archiving.

---

## ✨ Features

- 🔐 **Authentication & Security**
  - User registration & login with encrypted passwords (`bcrypt`).
  - JWT token authentication stored in HTTP-only cookies and headers.
  - Password reset capability via email (`nodemailer`).
  - Protected chat routes & socket connection authorization middleware.

- 💬 **Real-Time Group Messaging**
  - WebSockets powered by **Socket.IO** for instantaneous message delivery.
  - Create, join, search, and manage custom chat groups.
  - Role-based permissions (Group Admin vs Regular Member).
  - Admin tools: Add/remove members, promote/demote admins, delete groups.

- 📁 **File & Media Sharing**
  - Upload & share attachments (images, PDFs, documents) in group chats using `multer`.
  - Secure local file storage and instant previews in the chat interface.

- 📦 **Automated Message Archiving**
  - Scheduled background cron job (`node-cron`) to archive older chat messages into an `ArchivedMessage` store, keeping primary database queries fast and responsive.

- 🌐 **Responsive Frontend**
  - Clean HTML, CSS, and Vanilla JavaScript UI.
  - Interactive chat dashboard with real-time room switching, online user tracking, and active group management.

---

## 🛠️ Tech Stack

- **Backend**: Node.js, Express.js
- **Real-Time Communication**: Socket.IO
- **Database & ORM**: MySQL, Sequelize ORM
- **Authentication**: JSON Web Tokens (JWT), Bcrypt
- **File Handling**: Multer
- **Scheduling**: Node-cron
- **Email Service**: Nodemailer
- **Frontend**: HTML5, CSS3, JavaScript (ES6+)

---

## 📁 Project Structure

```
.
├── config/
│   └── database.js          # Sequelize MySQL connection setup
├── controllers/
│   ├── authController.js    # User signup, login, password reset logic
│   ├── groupController.js   # Group creation, admin actions, member management
│   └── messageController.js # Message creation, fetching, file attachments
├── middleware/
│   ├── auth.js              # JWT verification middleware
│   ├── routeProtection.js   # Express page route protection
│   └── upload.js            # Multer storage configuration for uploads
├── models/
│   ├── User.js              # User schema definition
│   ├── Group.js             # Group schema definition
│   ├── GroupMember.js       # Group-User relationship & role schema
│   ├── Message.js           # Live message schema
│   ├── ArchivedMessage.js   # Archived message schema
│   └── associations.js      # Sequelize model associations
├── public/
│   ├── index.html           # Landing page
│   ├── login.html           # User login UI
│   ├── signup.html          # User registration UI
│   ├── chat.html            # Main chat interface
│   ├── reset-password.html  # Password recovery UI
│   ├── css/
│   │   └── style.css        # Responsive styling
│   └── js/
│       ├── auth.js          # Authentication client logic
│       └── chat.js          # Socket.IO client & chat UI logic
├── routes/
│   ├── authRoutes.js        # Auth API endpoints
│   ├── groupRoutes.js       # Group management API endpoints
│   ├── messageRoutes.js     # Message history & upload API endpoints
│   └── index.js             # API route aggregator
├── scripts/
│   ├── setupDatabase.js     # Database initialization script
│   └── archiveMessages.js   # Background message archiving cron job
├── sockets/
│   └── index.js             # Socket.IO connection & event handlers
├── utils/
│   └── shutdown.js          # Graceful application shutdown utility
├── .env                     # Environment variables configuration
├── server.js                # Main application entry point
└── package.json             # Dependencies and npm scripts
```

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v16+ recommended)
- [MySQL Server](https://www.mysql.com/) installed and running locally or remotely

---

### Installation & Setup

1. **Clone the Repository**
   ```bash
   git clone https://github.com/SaurabhKP28/GroupChatNode.git
   cd GroupChatNode
   ```

2. **Install Dependencies**
   ```bash
   npm install
   ```

3. **Configure Environment Variables**
   Create a `.env` file in the root directory (or update existing configuration):
   ```env
   PORT=3000
   DB_HOST=localhost
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=group_chat_db
   JWT_SECRET=your_jwt_secret_key
   EMAIL_USER=your_email@gmail.com
   EMAIL_PASS=your_email_app_password
   ```

4. **Initialize Database**
   Run the database setup script to create required tables and associations:
   ```bash
   npm run setup
   ```

5. **Start the Application**
   - **Development mode** (with hot reload via Nodemon):
     ```bash
     npm run dev
     ```
   - **Production mode**:
     ```bash
     npm start
     ```

6. **Access in Browser**
   Open your browser and navigate to:
   ```
   http://localhost:3000
   ```

---

## 🔒 API & Real-Time Events

### API Endpoints

- **Auth**: `/api/auth/signup`, `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`
- **Groups**: `/api/groups` (GET, POST), `/api/groups/:groupId/members`, `/api/groups/:groupId/admins`
- **Messages**: `/api/messages/:groupId`, `/api/messages/upload`

### Socket.IO Events

- `connection`: Authenticates user via JWT socket middleware.
- `joinGroup`: Joins specific group chat socket room.
- `sendMessage`: Broadcasts real-time messages to group members.
- `leaveGroup`: Handles member departure from room.

---

## 📜 License

This project is open source and available under the [MIT License](LICENSE).
