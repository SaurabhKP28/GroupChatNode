
const API_BASE_URL = 'http://localhost:3000/api';
let socket;
let currentUser = null;
let currentGroupId = null;
let groups = [];
let currentGroupMembers = [];
let currentGroupSuperAdminId = null;
let lastMessageCount = 0;
let typingTimer = null;
let isTyping = false;
let connectionStatus = 'disconnected';
let tempMessageCounter = 0;

let currentUserRole = { isAdmin: false, isSuperAdmin: false }; // Track current user's role
// Map to store active typing users and their timeouts { userId: { name: '...', timeout: timerId } }
let typingUsers = {};
const TYPING_TIMEOUT_DELAY_MS = 2000; // Delay for hiding the indicator on the receiving end

// Utility function to check if the current user can delete a given message/file
function canDeleteMessage(messageData) {
    if (!currentUser || !currentGroupId) return false;

    // Get sender ID (handle both historical 'sender.id' and real-time 'senderId')
    const senderId = messageData.senderId || messageData.sender?.id;

    // 1. Check if the current user is the sender
    const isOwn = senderId === currentUser.id;
    if (isOwn) {
        return true;
    }

    // 2. Check if the current user is an admin or super admin in the current group
    // Use the currentUserRole global object for the current group's status
    if (currentUserRole.isAdmin || currentUserRole.isSuperAdmin) {
        // Admins can delete others' messages
        return true;
    }

    return false;
}

// Function to update delete button visibility for all messages in the current view
function updateDeleteButtonsVisibility() {
    if (!currentGroupId || !currentUser) return;

    // The logic is: after a role change, re-evaluate canDeleteMessage for all visible messages
    const messages = document.querySelectorAll('.message:not(.system)'); // Exclude system messages
    messages.forEach(messageElement => {
        const messageId = messageElement.dataset.messageId;
        if (!messageId) return;

        // Try to infer if it was an "own" message originally (simplification for already rendered chat)
        const isOwn = messageElement.classList.contains('own');

        // Note: For existing messages, we can't fully reconstruct the original messageData
        // from the DOM to use canDeleteMessage(messageData).
        // Instead, we rely on the global currentUserRole which has just been updated.
        const nowCanDelete = isOwn || currentUserRole.isAdmin || currentUserRole.isSuperAdmin;

        let deleteBtn = messageElement.querySelector('.message-delete-btn') || messageElement.querySelector('.file-actions .btn-danger');

        if (nowCanDelete) {
            // Check if the button is missing and inject it
            if (!deleteBtn) {
                const messageType = messageElement.querySelector('.file-message') ? 'file' : 'text';

                if (messageType === 'file') {
                    // Inject for file message (needs specific container)
                    const fileActionsDiv = messageElement.querySelector('.file-actions');
                    if (fileActionsDiv) {
                        // Check if a download button exists to insert the delete button after it
                        const downloadBtn = fileActionsDiv.querySelector('.btn-primary');
                        if (downloadBtn) {
                             downloadBtn.insertAdjacentHTML('afterend',
                                 `<button class="btn btn-danger" onclick="deleteMessage('${messageId}')">Delete</button>`
                            );
                        } else {
                            // Fallback if download button is missing (e.g., during upload status)
                            fileActionsDiv.insertAdjacentHTML('beforeend',
                                 `<button class="btn btn-danger" onclick="deleteMessage('${messageId}')">Delete</button>`
                            );
                        }
                    }
                } else {
                    // Inject for text message (needs specific container)
                    const timeSpan = messageElement.querySelector('.time');
                    if (timeSpan) {
                        timeSpan.insertAdjacentHTML('beforebegin',
                            `<button class="message-delete-btn" onclick="deleteMessage('${messageId}')" title="Delete message">×</button>`
                        );
                    }
                }
            }
        } else {
            // Check if the button exists and remove it
            if (deleteBtn) {
                // Remove button if user is no longer authorized and it's not their own message (simplification)
                // If it was their message, canDeleteMessage would return true via 'isOwn' check, so this removal logic is safe.
                deleteBtn.remove();
            }
        }
    });
    console.log(`Updated delete button visibility check completed based on new role: isAdmin=${currentUserRole.isAdmin}`);
}

// Function to update current user's role without reloading
function updateCurrentUserRole(groupId, newAdminStatus) {
    // Update in groups array
    const groupIndex = groups.findIndex(g => g.id === groupId);
    if (groupIndex !== -1) {
        groups[groupIndex].isAdmin = newAdminStatus;
        console.log(`Updated role for group ${groupId}: isAdmin=${newAdminStatus}`);
    }

    // Update current role tracking
    if (groupId === currentGroupId) {
        const currentGroup = groups.find(g => g.id === groupId);
        if (currentGroup) {
            currentUserRole.isAdmin = currentGroup.isAdmin;
            // isSuperAdmin remains unchanged unless explicitly changed elsewhere
            // Assuming isSuperAdmin status comes directly from the loaded group data and doesn't change via 'make-admin'
            currentUserRole.isSuperAdmin = currentGroup.isSuperAdmin;

            // Immediately update delete buttons in the visible chat without reloading
            updateDeleteButtonsVisibility();

            // Update chat header buttons
            updateChatHeaderButtons();
        }
    }
}

// Function to update chat header buttons based on current role (REPLACED updateAdminButtons)
function updateChatHeaderButtons() {
    const inviteBtn = document.getElementById('invite-btn');
    const makeAdminBtn = document.getElementById('make-admin-btn');
    const removeBtn = document.getElementById('remove-btn');
    const membersBtn = document.getElementById('members-btn');

    if (!inviteBtn || !makeAdminBtn || !removeBtn) return;

    if (!currentGroupId) {
        inviteBtn.style.display = 'none';
        makeAdminBtn.style.display = 'none';
        removeBtn.style.display = 'none';
        if (membersBtn) membersBtn.style.display = 'none';
        return;
    }

    const currentGroup = groups.find(g => g.id === currentGroupId);
    if (!currentGroup) return;

    const canManage = currentUserRole.isAdmin || currentUserRole.isSuperAdmin;
    const isSuperAdmin = currentUserRole.isSuperAdmin;

    inviteBtn.style.display = canManage ? 'inline-block' : 'none';
    removeBtn.style.display = canManage ? 'inline-block' : 'none';
    if (membersBtn) membersBtn.style.display = canManage ? 'inline-block' : 'none';

    // Only Super Admin can promote/demote
    if (isSuperAdmin) {
        makeAdminBtn.style.display = 'inline-block';
        makeAdminBtn.textContent = 'Manage Admins';
    } else {
        makeAdminBtn.style.display = 'none';
    }
}

// Initialize chat when page loads
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await initializeChat();
        createConnectionStatusIndicator();
    } catch (error) {
        console.error('Failed to initialize chat:', error);
        handleAuthError();
    }
});

// Initialize chat application
async function initializeChat() {
    try {
        // Get user data
        const userData = localStorage.getItem('user');
        const token = localStorage.getItem('token');

        if (!userData || !token) {
            console.log('No user data or token found');
            handleAuthError();
            return;
        }

        currentUser = JSON.parse(userData);

        // Validate token
        const isValid = await validateToken(token);
        if (!isValid) {
            console.log('Invalid token');
            handleAuthError();
            return;
        }

        // Update UI with user info
        document.getElementById('current-user-name').textContent = currentUser.name;

        // Initialize Socket.IO
        initializeSocket(token);

        // Load user groups
        await loadUserGroups();

        // Restore previous state if available
        restoreState();

        // Setup event listeners
        setupEventListeners();

        // Start connection monitoring for latency checks
        startConnectionMonitoring();

        console.log('Chat initialized successfully');
    } catch (error) {
        console.error('Initialize chat error:', error);
        // handleAuthError() will be called if a deeper error occurs
    }
}

// Validate token with server
async function validateToken(token) {
    try {
        const response = await fetch(`${API_BASE_URL}/groups/user-groups`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (response.status === 401) {
            return false;
        }

        return response.ok;
    } catch (error) {
        console.error('Token validation error:', error);
        return false;
    }
}


// Initialize Socket.IO connection
function initializeSocket(token) {
    try {
        // Assume 'io' function is loaded from a separate script tag (e.g., <script src="/socket.io/socket.io.js"></script>)
        if (typeof io === 'undefined') {
             console.error('Socket.IO client library (io) is not loaded.');
             return;
        }

        socket = io({
            auth: {
                token: token
            },
            transports: ['websocket', 'polling'],
            upgrade: true,
            reconnection: true,
            reconnectionAttempts: 5,
            reconnectionDelay: 1000,
            timeout: 20000
        });

        // Connection events
        socket.on('connect', () => {
            console.log('✅ Connected to server via socket');
            updateConnectionStatus('connected');
        });

        socket.on('disconnect', () => {
            console.log('❌ Disconnected from server');
            updateConnectionStatus('disconnected');
        });

        socket.on('reconnecting', () => {
            console.log('🔄 Reconnecting to server...');
            updateConnectionStatus('reconnecting');
        });

        socket.on('connect_error', (error) => {
            console.error('❌ Socket connection error:', error.message);
            updateConnectionStatus('disconnected');
            if (error.message === 'Authentication error' || error.message === 'User not found') {
                console.log('Authentication failed, redirecting to login');
                handleAuthError();
            }
        });

        // Message events
        socket.on('receive-message', (messageData) => {
            console.log('📨 Received message:', messageData);
            if (messageData.groupId === currentGroupId) {
                // Pass false for isHistorical as it's a real-time message
                displayMessage(messageData, false);
                scrollToBottom();
            }

            // Update last message in group list for ANY group
            // This is the real-time update path for the sidebar preview and list reordering.
            updateGroupLastMessage(messageData.groupId, {
                text: messageData.message,
                senderName: messageData.senderName,
                timestamp: messageData.timestamp
            });
        });

        socket.on('send-file-message', (fileMessage) => {
    // ✅ ignore own socket echo
    if (fileMessage.senderId === currentUser.id) return;

    if (fileMessage.groupId === currentGroupId) {
        displayMessage(fileMessage, false);
    }

    updateGroupLastMessage(fileMessage.groupId, {
        text: fileMessage.message,
        senderName: fileMessage.senderName,
        timestamp: fileMessage.createdAt || fileMessage.timestamp
    });
});

/*
        // ⭐ FIXED: Add listener for real-time file messages (emitted by sender in handleFileUpload)
        socket.on('send-file-message', (fileMessage) => {
            console.log('📨 Received file message:', fileMessage);
            if (fileMessage.groupId === currentGroupId) {
                // Display the file message with full metadata
                displayMessage(fileMessage, false);
                scrollToBottom();
            }

            // Update last message in group list for ANY group
            updateGroupLastMessage(fileMessage.groupId, {
                text: fileMessage.message,
                senderName: fileMessage.senderName,
                timestamp: fileMessage.createdAt || fileMessage.timestamp
            });
        });

        // Handle message deletion
        socket.on('message-deleted', (data) => {
            console.log('🗑️ Message deleted:', data);
            if (data.groupId === currentGroupId) {
                updateDeletedMessageInUI(data.messageId, data.newMessage, data.originalMessageType);
                //showNotification(`${data.originalMessageType === 'file' ? 'File' : 'Message'} deleted by ${data.deletedBy}`, 'success');
            }
        });


socket.on('message-deleted', async (data) => {
    if (data.groupId !== currentGroupId) return;

    // 🔥 FORCE SERVER-AUTHORITATIVE RE-SYNC
    await loadGroupMessages(currentGroupId);
    scrollToBottom();
});


        socket.on('message-deleted', (data) => {
    if (data.groupId !== currentGroupId) return;

    updateDeletedMessageInUI(
        data.messageId,
        data.newMessage
    );
});
*/

socket.on('message-deleted', (data) => {
    if (data.groupId !== currentGroupId) return;

    updateDeletedMessageInUI(
        data.messageId,
        data.originalMessageType
    );
});



        // Group events (remaining group logic is kept as in Block 1 for completeness)
        socket.on('group:added', (data) => {
            if (data.targetUserId === currentUser.id) {
                addGroupToSidebar(data.group);
                showNotification(`You were added to group: ${data.group.name}`, 'success');
            }
        });

        socket.on('group:removed', (data) => {
            if (data.targetUserId === currentUser.id) {
                removeGroupFromSidebar(data.groupId);
                showNotification(data.message, 'info');
                if (currentGroupId === data.groupId) {
                    clearChat();
                }
            }
        });

        // FIX: Ensure this event updates the DOM as well as the 'groups' array
        socket.on('group:lastMessage:updated', (data) => {
            // Update internal state and DOM element
            // This path is usually redundant if 'receive-message' works, but kept for robustness
            updateGroupLastMessage(data.groupId, data.lastMessage);
        });

        socket.on('group:members:updated', (data) => {
            if (data.groupId === currentGroupId) {
                currentGroupMembers = data.members;
                updateMemberCount(data.memberCount);

                const modal = document.getElementById('manage-users-modal');
                if (modal && modal.style.display === 'block') {
                    displayMembersInModal(currentGroupMembers);
                }

                if (data.action === 'invite' && data.user) {
                    showNotification(`${data.user.name} joined the group`, 'success');
                } else if (data.action === 'remove') {
                    showNotification(`Member was removed from the group`, 'info');
                } else if (data.action === 'promote') {
                    showNotification(`${data.userName} was promoted to admin`, 'success');
                } else if (data.action === 'demote') {
                    showNotification(`${data.userName} was demoted to member`, 'info');
                }
            }
        });

        // CORRECTED: Admin status update handler now uses updateCurrentUserRole
        socket.on('admin-status-updated', (data) => {
            if (data.targetUserId === currentUser.id) {
                // This is the correct way to handle a role change
                updateCurrentUserRole(data.groupId, data.newAdminStatus);
                const status = data.newAdminStatus ? 'promoted to admin' : 'demoted to member';
               // showNotification(`You were ${status}`, 'info');
                displayGroups(groups); // Refresh group list to show updated badge
            }
        });


        // Typing indicators (Receiving side) - Logic correctly excludes currentUser
        socket.on('user-typing', (data) => {
            if (data.groupId === currentGroupId && data.userId !== currentUser.id) {
                // Clear any existing timer as the user is actively typing
                clearTimeout(typingUsers[data.userId]?.timeout);
                // Store/update user as typing
                typingUsers[data.userId] = { name: data.userName };
                showTypingIndicator();
            }
        });

        socket.on('user-stopped-typing', (data) => {
            if (data.groupId === currentGroupId && data.userId !== currentUser.id) {
                // Set a timeout to hide the indicator after a delay
                const hideTimer = setTimeout(() => {
                    delete typingUsers[data.userId];
                    showTypingIndicator(); // Re-render to update the list
                }, TYPING_TIMEOUT_DELAY_MS);

                // Update the timeout property of the user, keeping their name
                typingUsers[data.userId] = {
                    name: data.userName,
                    timeout: hideTimer
                };
            }
        });

        // File upload progress & Connection quality
        socket.on('file-upload-progress', (data) => {
            if (data.groupId === currentGroupId) {
                showFileUploadProgress(data.fileName, data.progress, data.uploaderName);
            }
        });

        socket.on('pong', (data) => {
            const latency = Date.now() - data.timestamp;
            updateConnectionQuality(latency);
        });

    } catch (error) {
        console.error('Socket initialization error:', error);
    }
}

// Load user groups (kept as in Block 1 for continuity)
async function loadUserGroups() {
    try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/groups/user-groups`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            if (response.status === 401) {
                handleAuthError();
                return;
            }
            throw new Error('Failed to load groups');
        }

        const data = await response.json();
        groups = data.groups || [];

        displayGroups(groups);
        console.log('Groups loaded successfully');
    } catch (error) {
        console.error('Failed to load groups:', error);
        showNotification('Failed to load groups', 'error');
    }
}

// Display groups in sidebar (kept as in Block 1 for continuity)
function displayGroups(groupsList) {
    const groupsContainer = document.getElementById('groups-list');

    if (!groupsList || groupsList.length === 0) {
        groupsContainer.innerHTML = `
            <div class="empty-state">
                <h4>No Groups Yet</h4>
                <p>Create a new group to start chatting!</p>
            </div>
        `;
        return;
    }

    groupsContainer.innerHTML = groupsList.map(group => `
        <div class="group-item" data-group-id="${group.id}">
            <div class="group-info">
                <h4>${escapeHtml(group.name)}</h4>
                ${group.lastMessage ? `
                    <div class="last-message">
                        ${group.lastMessage.senderName}: ${escapeHtml(group.lastMessage.text.substring(0, 50))}${group.lastMessage.text.length > 50 ? '...' : ''}
                    </div>
                ` : '<div class="last-message">No messages yet</div>'}
                <div class="group-meta">
                    ${group.isSuperAdmin ? '<span class="super-admin-badge">Creator</span>' : ''}
                    ${group.isAdmin && !group.isSuperAdmin ? '<span class="admin-badge">Admin</span>' : ''}
                    <span class="member-count">${group.memberCount} members</span>
                    ${group.lastMessage ? `<span class="chat-time">${formatTime(group.lastMessage.timestamp)}</span>` : ''}
                </div>
            </div>
        </div>
    `).join('');

    // Add click listeners to group items
    document.querySelectorAll('.group-item').forEach(item => {
        item.removeEventListener('click', handleGroupItemClick); // Prevent duplicate listeners
        item.addEventListener('click', handleGroupItemClick);
    });

    // Re-highlight the active group if one is selected
    if (currentGroupId) {
         document.querySelector(`[data-group-id="${currentGroupId}"]`)?.classList.add('active');
    }
}

// Handler for group item click (to be used with removeEventListener/addEventListener)
function handleGroupItemClick(event) {
    const groupId = parseInt(event.currentTarget.dataset.groupId);
    selectGroup(groupId);
}


// Select a group (kept as in Block 1 for continuity)
async function selectGroup(groupId) {
    try {
        if (currentGroupId) {
            // Leave old room
            socket.emit('leave-group', currentGroupId);
        }

        currentGroupId = groupId;

        // Clear any active typing indicators from the previous group
        typingUsers = {};
        const typingWrapper = document.getElementById('typing-indicator-wrapper');
        if (typingWrapper) {
            typingWrapper.classList.remove('typing-active');
        }

        // Save state
        saveState();

        // Update UI
        document.querySelectorAll('.group-item').forEach(item => {
            item.classList.remove('active');
        });
        // Check for existence before adding class (safe guard for group removal/reloading)
        const selectedGroupItem = document.querySelector(`[data-group-id="${groupId}"]`);
        if (selectedGroupItem) {
             selectedGroupItem.classList.add('active');
        }


        // Find group data
        const group = groups.find(g => g.id === groupId);
        if (!group) return;

        // Update chat header
        document.getElementById('chat-name').textContent = group.name;

        // Update current user role tracking
        currentUserRole.isAdmin = group.isAdmin;
        currentUserRole.isSuperAdmin = group.isSuperAdmin;

        // Update chat header buttons
        updateChatHeaderButtons();

        // Enable input
        document.getElementById('message-input').disabled = false;
        document.getElementById('send-btn').disabled = false;
        document.getElementById('file-btn').disabled = false;

        // Join group room
        socket.emit('join-group', groupId);

        // Load messages and members
        await Promise.all([
            loadGroupMessages(groupId),
            loadGroupMembers(groupId)
        ]);

    } catch (error) {
        console.error('Error selecting group:', error);
        showNotification('Failed to select group', 'error');
    }
}

// Load group messages (kept as in Block 1 for continuity)
async function loadGroupMessages(groupId) {
    try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/messages/${groupId}`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error('Failed to load messages');
        }

        const data = await response.json();
        const messages = data.messages || [];

        displayMessages(messages); // Pass true for historical messages is handled internally now
        lastMessageCount = messages.length;
        scrollToBottom();

    } catch (error) {
        console.error('Failed to load messages:', error);
        showNotification('Failed to load messages', 'error');
    }
}

// Load group members (kept as in Block 1 for continuity)
async function loadGroupMembers(groupId) {
    try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/groups/${groupId}/members`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error('Failed to load group members');
        }

        const data = await response.json();
        currentGroupMembers = data.members || [];
        currentGroupSuperAdminId = data.superAdminId;

        // Update member count in UI
        updateMemberCount(currentGroupMembers.length);

    } catch (error) {
        console.error('Failed to load group members:', error);
        showNotification('Failed to load group members', 'error');
    }
}

// Update member count in UI (kept as in Block 1 for continuity)
function updateMemberCount(count) {
    // Update in DOM sidebar
    const groupElement = document.querySelector(`[data-group-id="${currentGroupId}"]`);
    if (groupElement) {
        const memberCountElement = groupElement.querySelector('.member-count');
        if (memberCountElement) {
            memberCountElement.textContent = `${count} members`;
        }
    }

    // Update in groups array
    const groupIndex = groups.findIndex(g => g.id === currentGroupId);
    if (groupIndex !== -1) {
        groups[groupIndex].memberCount = count;
    }
}

// Display messages (for initial load) - MODIFIED to use canDeleteMessage
function displayMessages(messages) {
    const messagesContainer = document.getElementById('chat-messages');

    if (!messages || messages.length === 0) {
        messagesContainer.innerHTML = `
            <div class="empty-messages">
                <h4>No messages yet</h4>
                <p>Start the conversation by sending a message!</p>
            </div>
        `;
        return;
    }

    messagesContainer.innerHTML = messages.map(message => {
        // System message or already deleted message from history
        if (message.messageType === 'system' || message.isDeleted) {
            const messageText = message.isDeleted ? 'Message deleted' : message.message;
            return `
                <div class="message system" data-message-id="${message.id}">
                    <div class="system-text ${message.isDeleted ? 'deleted-message' : ''}">${escapeHtml(messageText)}</div>
                    <span class="time">${formatTime(message.createdAt)}</span>
                </div>
            `;
        }

        // Regular message logic
        const isOwn = message.sender && message.sender.id === currentUser.id;
        const messageClass = isOwn ? 'message own' : 'message other';
        const canDelete = canDeleteMessage(message);

        if (message.messageType === 'file') {
            // ⭐ IMPORTANT: This section relies on the server returning fileUrl, fileName, and fileSize
            // for historical messages. If the server does not, files will disappear on reload.
            return `
                <div class="${messageClass}" data-message-id="${message.id}">
                    ${!isOwn && message.sender ? `<div class="sender">${escapeHtml(message.sender.name)}</div>` : ''}
                    <div class="file-message">
                        <div class="file-icon">📎</div>
                        <div class="file-info">
                            <h5>${escapeHtml(message.fileName || 'File')}</h5>
                            <div class="file-size">${formatFileSize(message.fileSize || 0)}</div>
                            <div class="file-actions">
                                <a href="${message.fileUrl}" target="_blank" class="btn btn-primary">Download</a>
                                ${canDelete ? `<button class="btn btn-danger" onclick="deleteMessage('${message.id}')">Delete</button>` : ''}
                            </div>
                        </div>
                    </div>
                    <span class="time">${formatTime(message.createdAt)}</span>
                </div>
            `;
        }

        return `
            <div class="${messageClass}" data-message-id="${message.id}">
                ${!isOwn && message.sender ? `<div class="sender">${escapeHtml(message.sender.name)}</div>` : ''}
                <div class="text">${escapeHtml(message.message)}</div>
                ${canDelete ? `<button class="message-delete-btn" onclick="deleteMessage('${message.id}')" title="Delete message">×</button>` : ''}
                <span class="time">${formatTime(message.createdAt)}</span>
            </div>
        `;
    }).join('');
}

// Display single message (for real-time and optimistic update) - MODIFIED to use canDeleteMessage
function displayMessage(messageData, isHistorical = false) {
    const messagesContainer = document.getElementById('chat-messages');

    // Remove empty state if present
    const emptyState = messagesContainer.querySelector('.empty-messages');
    if (emptyState) {
        emptyState.remove();
    }

    // Determine sender ID based on available property
    const senderId = messageData.senderId || messageData.sender?.id;

    const isOwn = senderId === currentUser.id;
    const isSystemMessage = messageData.messageType === 'system' || !senderId;
    // canDelete relies on the messageData having senderId or sender object
    const canDelete = canDeleteMessage(messageData);


    const messageElement = document.createElement('div');
    messageElement.className = `message ${isOwn ? 'own' : isSystemMessage ? 'system' : 'other'}`;
    messageElement.setAttribute('data-message-id', messageData.id);

    // Get sender name safely for optimistic updates (where 'sender' object might be present)
    const senderName = messageData.senderName || messageData.sender?.name || 'System';

    if (isSystemMessage) {
        messageElement.innerHTML = `
            <div class="system-text">${escapeHtml(messageData.message)}</div>
            <span class="time">${formatTime(messageData.timestamp || new Date().toISOString())}</span>
        `;
    } else if (messageData.messageType === 'file') {
        // Handle file message structure (simplified for optimistic display)
        // fileUrl is now guaranteed to be present from the server response in both sender's & receiver's paths
        const fileUrl = messageData.fileUrl || '#';
        const fileActionsHtml = fileUrl && fileUrl !== '#' ? `
            <a href="${fileUrl}" target="_blank" class="btn btn-primary">Download</a>
            ${canDelete ? `<button class="btn btn-danger" onclick="deleteMessage('${messageData.id}')">Delete</button>` : ''}
        ` : '<span class="status-text">Uploading...</span>';

        messageElement.innerHTML = `
            ${!isOwn ? `<div class="sender">${escapeHtml(senderName)}</div>` : ''}
            <div class="file-message">
                <div class="file-icon">📎</div>
                <div class="file-info">
                    <h5>${escapeHtml(messageData.fileName || 'File')}</h5>
                    <div class="file-size">${formatFileSize(messageData.fileSize || 0)}</div>
                    <div class="file-actions">
                        ${fileActionsHtml}
                    </div>
                </div>
            </div>
            <span class="time">${formatTime(messageData.timestamp || new Date().toISOString())}</span>
        `;
    } else {
        // Regular user message
        messageElement.innerHTML = `
            ${!isOwn ? `<div class="sender">${escapeHtml(senderName)}</div>` : ''}
            <div class="text">${escapeHtml(messageData.message)}</div>
            ${canDelete ? `<button class="message-delete-btn" onclick="deleteMessage('${messageData.id}')" title="Delete message">×</button>` : ''}
            <span class="time">${formatTime(messageData.timestamp || new Date().toISOString())}</span>
        `;
    }

    messagesContainer.appendChild(messageElement);
    lastMessageCount++;

    if (!isHistorical) {
        scrollToBottom();
    }

    // Clear typing indicator for the received message's sender
    if (!isOwn && senderId) {
        delete typingUsers[senderId];
        showTypingIndicator();
    }
}

// Update message ID after successful server response (from Block 2's logic)
function updateMessageId(tempId, realId) {
    const messageElement = document.querySelector(`[data-message-id="${tempId}"]`);
    if (messageElement) {
        messageElement.setAttribute('data-message-id', realId);

        // Update delete button onclick if it exists
        const deleteBtn = messageElement.querySelector('.message-delete-btn') || messageElement.querySelector('.file-actions .btn-danger');
        if (deleteBtn) {
            deleteBtn.setAttribute('onclick', `deleteMessage('${realId}')`);
        }

        console.log(`Updated message ID from ${tempId} to ${realId}`);
    }
}


// Handle send message (adopted from Block 2 with necessary utility re-integration)
async function handleSendMessage() {
    const messageInput = document.getElementById('message-input');
    const message = messageInput.value.trim();

    if (!message || !currentGroupId) {
        return;
    }

    // Clear input immediately
    messageInput.value = '';

    // Stop typing indicator on the sender side
    stopTyping();

    try {
        // Generate temporary ID
        const tempId = `temp-${Date.now()}-${++tempMessageCounter}`;

        // Display message immediately with temporary ID (Optimistic UI Update)
        const tempMessageData = {
            id: tempId,
            message: message,
            messageType: 'user',
            sender: {
                id: currentUser.id,
                name: currentUser.name
            },
            senderId: currentUser.id, // Ensure senderId is set for canDeleteMessage check
            timestamp: new Date().toISOString()
        };

        displayMessage(tempMessageData, false);

        // Send to server
        const token = localStorage.getItem('token');

        const response = await fetch(`${API_BASE_URL}/messages`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                groupId: currentGroupId,
                message: message,
                messageType: 'user'
            })
        });

        if (!response.ok) {
            throw new Error('Failed to send message');
        }

        const data = await response.json();
        console.log('Message sent:', data);

        // Update temporary message with real ID
        updateMessageId(tempId, data.data.id);

        // Update last message in group list
        updateGroupLastMessage(currentGroupId, {
            text: message,
            senderName: currentUser.name,
            timestamp: data.data.createdAt
        });

        // Emit socket event for real-time updates to other users
        if (socket) {
            // Note: The 'receive-message' handler on the client should handle this simple text message.
            socket.emit('message-sent', {
                groupId: currentGroupId,
                messageId: data.data.id,
                message: message,
                messageType: 'user',
                createdAt: data.data.createdAt
            });
        }

    } catch (error) {
        console.error('Error sending message:', error);
        showNotification('Failed to send message', 'error');

        // Remove the temporary message on error
        const tempElement = document.querySelector(`[data-message-id^="temp-"]`);
        if (tempElement) {
            tempElement.remove();
        }
    }
}

// Setup event listeners (updated to use handleSendMessage)
function setupEventListeners() {
    // Send message
    document.getElementById('send-btn').addEventListener('click', handleSendMessage);
    document.getElementById('message-input').addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { // Prevent new line on Enter
            e.preventDefault();
            handleSendMessage();
        } else {
            handleTyping();
        }
    });

    // Handle typing indicators
    document.getElementById('message-input').addEventListener('input', handleTyping);
    document.getElementById('message-input').addEventListener('blur', stopTyping);

    // ... (Rest of event listeners are largely the same)
    // Create group
    document.getElementById('create-group-btn').addEventListener('click', () => {
        document.getElementById('create-group-modal').style.display = 'block';
    });

    // Create group form
    document.getElementById('create-group-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await createGroup();
    });

    // Invite users
    document.getElementById('invite-btn').addEventListener('click', () => {
        document.getElementById('search-modal').style.display = 'block';
        document.getElementById('search-input').focus();
    });

    // Search users
    document.getElementById('search-input').addEventListener('input', debounce(searchUsers, 300));

    // Make admin / Manage admins
    document.getElementById('make-admin-btn').addEventListener('click', () => {
        document.getElementById('manage-users-modal').style.display = 'block';
        document.getElementById('manage-users-title').textContent = 'Manage Admins';
        displayMembersInModal(currentGroupMembers, 'admin');
    });

    // Remove member
    document.getElementById('remove-btn').addEventListener('click', () => {
        document.getElementById('manage-users-modal').style.display = 'block';
        document.getElementById('manage-users-title').textContent = 'Remove Member';
        displayMembersInModal(currentGroupMembers, 'remove');
    });

    // File upload
    document.getElementById('file-btn').addEventListener('click', () => {
        document.getElementById('file-input').click();
    });

    document.getElementById('file-input').addEventListener('change', handleFileUpload);

    // Logout
    document.getElementById('logout-btn').addEventListener('click', logout);

    // Modal close buttons
    document.querySelectorAll('.close').forEach(closeBtn => {
        closeBtn.addEventListener('click', (e) => {
            e.target.closest('.modal').style.display = 'none';
        });
    });

    // Close modals when clicking outside
    window.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal')) {
            e.target.style.display = 'none';
        }
    });
}

// Handle typing indicators (Sending side) (kept as in Block 1)
function handleTyping() {
    if (!currentGroupId || !socket) return;

    if (!isTyping) {
        isTyping = true;
        socket.emit('typing-start', { groupId: currentGroupId });
    }

    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
        stopTyping();
    }, 300);
}

function stopTyping(force = false) {
    if ((isTyping || force) && currentGroupId && socket) {
        isTyping = false;
        socket.emit('typing-stop', { groupId: currentGroupId });
    }
    clearTimeout(typingTimer);
}

// Show typing indicator (Receiving side - FIXED for single user message)
function showTypingIndicator() {
    const typingWrapper = document.getElementById('typing-indicator-wrapper');
    const typingUserName = document.getElementById('typing-user-name');

    // Filter out users who have a hide timeout but haven't been removed yet
    const users = Object.values(typingUsers).map(u => u.name).filter(Boolean);
    const userCount = users.length;

    if (userCount === 0) {
        typingWrapper.classList.remove('typing-active');
        return;
    }

    let text;
    if (userCount === 1) {
        // FIXED: Ensure "is typing..." is appended for a single user
        text = `${escapeHtml(users[0])} `;
    } else if (userCount === 2) {
        text = `${escapeHtml(users[0])} and ${escapeHtml(users[1])} are typing...`;
    } else {
        // Corrected the phrasing for multiple users
        text = `${escapeHtml(users[0])} and ${userCount - 1} others are typing...`;
    }

    typingUserName.textContent = text;
    typingWrapper.classList.add('typing-active');

    scrollToBottom();
}

// Create connection status indicator (kept as in Block 1 for continuity)
function createConnectionStatusIndicator() {
    // Placeholder function, as the indicator is assumed to be in the HTML.
}

// Update connection status (kept as in Block 1 for continuity)
function updateConnectionStatus(status) {
    connectionStatus = status;
    const headerStatusIndicator = document.getElementById('group-connection-status');

    if (headerStatusIndicator) {
        headerStatusIndicator.className = `connection-status ${status}`;
        switch (status) {
            case 'connected':
                headerStatusIndicator.textContent = '🟢 Connected';
                break;
            case 'disconnected':
                headerStatusIndicator.textContent = '🔴 Disconnected';
                break;
            case 'reconnecting':
                headerStatusIndicator.textContent = '🟡 Reconnecting...';
                break;
        }
    }
}

// Update connection quality based on latency (kept as in Block 1 for continuity)
function updateConnectionQuality(latency) {
    const statusIndicator = document.getElementById('group-connection-status');
    if (statusIndicator && connectionStatus === 'connected') {
        let quality = '';
        if (latency < 100) {
            quality = '🟢 Excellent';
        } else if (latency < 300) {
            quality = '🟡 Good';
        } else {
            quality = '🔴 Poor';
        }
        statusIndicator.textContent = quality;
    }
}

// Show file upload progress (kept as in Block 1 for continuity)
function showFileUploadProgress(fileName, progress, uploaderName) {
    const messagesContainer = document.getElementById('chat-messages');
    let progressIndicator = document.getElementById(`progress-${fileName}`);

    if (!progressIndicator) {
        progressIndicator = document.createElement('div');
        progressIndicator.id = `progress-${fileName}`;
        progressIndicator.className = 'file-upload-progress';
        messagesContainer.appendChild(progressIndicator);
    }

    progressIndicator.innerHTML = `
        <div class="file-icon">📎</div>
        <div style="flex: 1;">
            <div style="font-weight: 600; margin-bottom: 0.5rem;">
                ${escapeHtml(uploaderName)} is uploading ${escapeHtml(fileName)}
            </div>
            <div class="progress-bar">
                <div class="progress-fill" style="width: ${progress}%"></div>
            </div>
        </div>
        <div class="progress-text">${progress}%</div>
    `;

    if (progress >= 100) {
        setTimeout(() => {
            if (progressIndicator && progressIndicator.parentNode) {
                progressIndicator.parentNode.removeChild(progressIndicator);
            }
        }, 2000);
    }

    scrollToBottom();
}


// Simplified file upload (kept as in Block 1 for continuity)
async function handleFileUpload(event) {
    try {
        const file = event.target.files[0];
        if (!file || !currentGroupId) return;

        // Check file size (25MB limit)
        if (file.size > 25 * 1024 * 1024) {
            showNotification('File size must be less than 25MB', 'error');
            return;
        }

        // Show uploading state
        const fileBtn = document.getElementById('file-btn');
        fileBtn.classList.add('uploading');
        fileBtn.disabled = true;

        // Show uploading notification
        showNotification('Uploading file...', 'info');

        const formData = new FormData();
        formData.append('file', file);
        formData.append('groupId', currentGroupId);

        const token = localStorage.getItem('token');

        // Create XMLHttpRequest (without progress tracking)
        const xhr = new XMLHttpRequest();

        // Handle completion
        xhr.addEventListener('load', () => {
            fileBtn.classList.remove('uploading');
            fileBtn.disabled = false;

            if (xhr.status === 201) {
                const data = JSON.parse(xhr.responseText);

                // ⭐ FIXED: Construct a complete fileMessage object using server response
                const fileMessage = {
                    id: data.data.id,
                    groupId: currentGroupId, // Added for consistency
                    senderId: currentUser.id,
                    senderName: currentUser.name,
                    message: data.data.message,
                    messageType: 'file',
                    fileUrl: data.data.fileUrl, // CRITICAL: From server response
                    fileName: data.data.fileName, // CRITICAL: From server response
                    fileSize: data.data.fileSize, // CRITICAL: From server response
                    isDeleted: data.data.isDeleted,
                    timestamp: data.data.createdAt
                };

                // Display file message immediately
                displayMessage(fileMessage, false);

                // Emit socket event for real-time delivery to other users using the full object
                socket.emit('send-file-message', fileMessage);

                // Update last message in group list
                updateGroupLastMessage(currentGroupId, {
                    text: fileMessage.message,
                    senderName: currentUser.name,
                    timestamp: fileMessage.timestamp
                });

                scrollToBottom();
                showNotification('File uploaded successfully!', 'success');
            } else {
                try {
                     const errorData = JSON.parse(xhr.responseText);
                     showNotification(errorData.error || 'Failed to upload file', 'error');
                } catch (e) {
                     showNotification('Failed to upload file due to server error', 'error');
                }
            }

            // Clear file input
            event.target.value = '';
        });

        // Handle errors
        xhr.addEventListener('error', () => {
            fileBtn.classList.remove('uploading');
            fileBtn.disabled = false;
            showNotification('Failed to upload file', 'error');
            event.target.value = '';
        });

        // Send request
        xhr.open('POST', `${API_BASE_URL}/messages/upload`);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.send(formData);

    } catch (error) {
        console.error('File upload error:', error);
        showNotification('Failed to upload file', 'error');

        // Reset button state
        const fileBtn = document.getElementById('file-btn');
        fileBtn.classList.remove('uploading');
        fileBtn.disabled = false;
        event.target.value = '';
    }
}


// Ping server periodically to check connection quality (kept as in Block 1 for continuity)
function startConnectionMonitoring() {
    if (socket) {
        setInterval(() => {
            if (socket.connected) {
                socket.emit('ping', { timestamp: Date.now() });
            }
        }, 30000); // Ping every 30 seconds
    }
}

// Create group (kept as in Block 1 for continuity)
async function createGroup() {
    try {
        const name = document.getElementById('group-name-input').value.trim();
        const description = document.getElementById('group-description').value.trim();

        if (!name) {
            showNotification('Group name is required', 'error');
            return;
        }

        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/groups`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ name, description })
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || 'Failed to create group');
        }

        const data = await response.json();

        // Add to groups list
        groups.unshift(data.group);
        displayGroups(groups);

        // Close modal and reset form
        document.getElementById('create-group-modal').style.display = 'none';
        document.getElementById('create-group-form').reset();

        showNotification('Group created successfully!', 'success');

        // Auto-select the new group
        selectGroup(data.group.id);

    } catch (error) {
        console.error('Create group error:', error);
        showNotification(error.message || 'Failed to create group', 'error');
    }
}

// Search users (kept as in Block 1 for continuity)
async function searchUsers() {
    try {
        const query = document.getElementById('search-input').value.trim();
        const resultsContainer = document.getElementById('search-results');

        if (query.length < 2) {
            resultsContainer.innerHTML = '<p class="search-hint">Type at least 2 characters to search users...</p>';
            return;
        }

        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/groups/search-users?query=${encodeURIComponent(query)}&groupId=${currentGroupId}`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error('Failed to search users');
        }

        const data = await response.json();
        const users = data.users || [];

        if (users.length === 0) {
            resultsContainer.innerHTML = '<p class="search-hint">No users found</p>';
            return;
        }

        resultsContainer.innerHTML = users.map(user => `
            <div class="user-item">
                <div class="user-info">
                    <h4>${escapeHtml(user.name)}</h4>
                    <p>${escapeHtml(user.email)}</p>
                    <p>${escapeHtml(user.mobile)}</p>
                </div>
                <div class="user-actions">
                    <button class="btn btn-primary" onclick="inviteUser(${user.id}, '${escapeHtml(user.name)}')">
                        Invite
                    </button>
                </div>
            </div>
        `).join('');

    } catch (error) {
        console.error('Search users error:', error);
        showNotification('Failed to search users', 'error');
    }
}

// Invite user to group (kept as in Block 1 for continuity)
async function inviteUser(userId, userName) {
    try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/groups/invite`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                groupId: currentGroupId,
                userId: userId
            })
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || 'Failed to invite user');
        }

        const data = await response.json();

        // Update local members list
        currentGroupMembers = data.members;

        // Emit socket event for real-time update
        const group = groups.find(g => g.id === currentGroupId);
        socket.emit('invite-user-to-group', {
            groupId: currentGroupId,
            userId: userId,
            groupName: group.name,
            adminName: currentUser.name,
            memberCount: data.memberCount,
            invitedUser: data.user,
            systemMessage: data.systemMessage,
            members: data.members
        });

        //showNotification(`${userName} invited successfully!`, 'success');

        // Close modal and clear search
        document.getElementById('search-modal').style.display = 'none';
        document.getElementById('search-input').value = '';
        document.getElementById('search-results').innerHTML = '<p class="search-hint">Type at least 2 characters to search users...</p>';

    } catch (error) {
        console.error('Invite user error:', error);
        showNotification(error.message, 'error');
    }
}

// Display members in modal (kept as in Block 1 for continuity)
function displayMembersInModal(members, action = 'view') {
    const container = document.getElementById('group-members');

    if (!container) return; // Safety check

    if (!members || members.length === 0) {
        container.innerHTML = '<p class="search-hint">No members found</p>';
        return;
    }

    let filteredMembers = [...members];

    const currentGroup = groups.find(g => g.id === currentGroupId);
    const isSuperAdmin = currentGroup && currentGroup.isSuperAdmin;
    const isRegularAdmin = currentGroup && currentGroup.isAdmin && !isSuperAdmin;


    // Filter based on action and permissions
    if (action === 'admin') {
        // Only show non-super-admin members for admin management
        filteredMembers = members.filter(member =>
            member.id !== currentUser.id && !member.isSuperAdmin
        );
    } else if (action === 'remove') {
        if (isSuperAdmin) {
            // Super admin can remove anyone except themselves and super admins
            filteredMembers = members.filter(member =>
                member.id !== currentUser.id && !member.isSuperAdmin
            );
        } else if (isRegularAdmin) {
            // Regular admin can only remove non-admin members
            filteredMembers = members.filter(member =>
                member.id !== currentUser.id && !member.isAdmin && !member.isSuperAdmin
            );
        } else {
            // Non-admin cannot remove anyone
            filteredMembers = [];
        }
    }

    if (filteredMembers.length === 0) {
        let message = 'No eligible members found';
        if (action === 'admin') {
            message = 'All eligible members are managed';
        } else if (action === 'remove') {
            message = 'No members can be removed';
        }
        container.innerHTML = `<p class="search-hint">${message}</p>`;
        return;
    }

    container.innerHTML = filteredMembers.map(member => {
        let buttonHtml = '';
        let statusBadge = '';

        if (member.isSuperAdmin) {
            statusBadge = '<span class="super-admin-badge">Creator</span>';
        } else if (member.isAdmin) {
            statusBadge = '<span class="admin-badge">Admin</span>';
        }

        if (action === 'admin') {
            if (member.isAdmin) {
                buttonHtml = `<button class="btn btn-warning" onclick="toggleAdminStatus(${member.id}, '${escapeHtml(member.name)}', false)">Demote</button>`;
            } else {
                buttonHtml = `<button class="btn btn-primary" onclick="toggleAdminStatus(${member.id}, '${escapeHtml(member.name)}', true)">Promote</button>`;
            }
        } else if (action === 'remove') {
            buttonHtml = `<button class="btn btn-danger" onclick="removeUser(${member.id}, '${escapeHtml(member.name)}')">Remove</button>`;
        }

        return `
            <div class="user-item">
                <div class="user-info">
                    <h4>${escapeHtml(member.name)} ${statusBadge}</h4>
                    <p>${escapeHtml(member.email)}</p>
                    <p>Joined: ${formatTime(member.joinedAt)}</p>
                </div>
                <div class="user-actions">
                    ${buttonHtml}
                </div>
            </div>
        `;
    }).join('');
}

// Toggle admin status (promote/demote) (kept as in Block 1 for continuity)
async function toggleAdminStatus(userId, userName, promote) {
    try {
        const action = promote ? 'promote' : 'demote';
        const confirmMessage = `Are you sure you want to ${action} ${userName} ${promote ? 'to admin' : 'to member'}?`;

        if (!confirm(confirmMessage)) {
            return;
        }

        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/groups/make-admin`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                groupId: currentGroupId,
                userId: userId,
                // Server should handle the logic based on its current status, but sending a hint is fine
                promote: promote 
            })
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || `Failed to ${action} user`);
        }

        const data = await response.json();

        // Update local members list
        currentGroupMembers = data.members;

        // Emit socket event
        socket.emit('admin-status-changed', {
            groupId: currentGroupId,
            userId: userId,
            userName: userName,
            newAdminStatus: data.newAdminStatus,
            systemMessage: data.systemMessage,
            members: data.members
        });

        const actionText = data.newAdminStatus ? 'promoted to admin' : 'demoted to member';
        //showNotification(`${userName} ${actionText}!`, 'success');

        // Refresh the modal display
        displayMembersInModal(currentGroupMembers, 'admin');

    } catch (error) {
        console.error('Toggle admin status error:', error);
        showNotification(error.message, 'error');
    }
}

// Remove user from group (kept as in Block 1 for continuity)
async function removeUser(userId, userName) {
    try {
        if (!confirm(`Are you sure you want to remove ${userName} from the group?`)) {
            return;
        }

        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/groups/${currentGroupId}/members/${userId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || 'Failed to remove user');
        }

        const data = await response.json();

        // Update local members list
        currentGroupMembers = data.members;

        // Emit socket event
        const group = groups.find(g => g.id === currentGroupId);
        socket.emit('remove-user-from-group', {
            groupId: currentGroupId,
            userId: userId,
            userName: userName,
            groupName: group.name,
            systemMessage: data.systemMessage,
            memberCount: data.memberCount,
            members: data.members
        });

        showNotification(`${userName} removed from group`, 'success');

        // Close modal or refresh modal display
        const modal = document.getElementById('manage-users-modal');
        if (modal && modal.style.display === 'block') {
             // Refresh the modal display, assuming it's still for 'remove' action
             displayMembersInModal(currentGroupMembers, 'remove');
        } else {
             // Fallback to closing if needed, but refreshing is better if open
             modal.style.display = 'none';
        }


    } catch (error) {
        console.error('Remove user error:', error);
        showNotification(error.message, 'error');
    }
}
/*
// Delete message function (adopted from Block 2 with full message element logic)
async function deleteMessage(messageId) {
    try {
        const messageElement = document.querySelector(`[data-message-id="${messageId}"]`);
        // Check for file message based on content inside the element (safer than checking messageData)
        const isFileMessage = messageElement && messageElement.querySelector('.file-message');

        const confirmText = isFileMessage ?
            'Are you sure you want to delete this file? The file will be permanently removed from the server.' :
            'Are you sure you want to delete this message?';

        if (!confirm(confirmText)) {
            return;
        }

        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE_URL}/messages/${messageId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || 'Failed to delete message');
        }

        const data = await response.json();

        // Update message in UI immediately
        updateDeletedMessageInUI(messageId, data.newMessage, data.originalMessageType);

        // Emit socket event to notify other users
        socket.emit('delete-message', {
            messageId: messageId,
            groupId: currentGroupId,
            deletedBy: data.deletedBy,
            newMessage: data.newMessage,
            originalMessageType: data.originalMessageType
        });

        const itemType = data.originalMessageType === 'file' ? 'File' : 'Message';
        //showNotification(`${itemType} deleted successfully`, 'success');

    } catch (error) {
        console.error('Delete message error:', error);
        showNotification(error.message, 'error');
    }
}

// Update deleted message in UI (re-introduced/modified from Block 1/2's necessary utility)
function updateDeletedMessageInUI(messageId, newMessage, originalMessageType) {
    const messageElement = document.querySelector(`[data-message-id="${messageId}"]`);
    if (messageElement) {
        // Transform to system message
        messageElement.className = 'message system';
        messageElement.innerHTML = `
            <div class="system-text deleted-message">${escapeHtml(newMessage)}</div>
            <span class="time">${formatTime(new Date().toISOString())}</span>
        `;

        // Add fade effect (optional, but in Block 1)
        messageElement.style.opacity = '0.7';
        messageElement.style.transition = 'all 0.3s ease';
    }
}


function updateDeletedMessageInUI(messageId, newMessage) {
    const messageElement = document.querySelector(
        `[data-message-id="${messageId}"]`
    );
    if (!messageElement) return;

    // remove delete controls
    messageElement.querySelector('.message-delete-btn')?.remove();
    messageElement.querySelector('.file-actions')?.remove();

    // update content without destroying DOM
    const target =
        messageElement.querySelector('.text') ||
        messageElement.querySelector('.file-info');

    if (target) {
        target.innerHTML = `<span class="deleted-message">${escapeHtml(newMessage)}</span>`;
    }

    messageElement.classList.add('system');
}

*/

function updateDeletedMessageInUI(messageId, originalMessageType) {
    const messageElement = document.querySelector(
        `[data-message-id="${messageId}"]`
    );
    if (!messageElement) return;

    // Decide text based on type
    const deletedText =
        originalMessageType === 'file'
            ? 'File deleted'
            : 'Message deleted';

    // Convert into a clean system message
    messageElement.className = 'message system';
    messageElement.innerHTML = `
        <div class="system-text deleted-message">
            ${deletedText}
        </div>
        <span class="time">${formatTime(new Date().toISOString())}</span>
    `;
}


// Delete message (SERVER-AUTHORITATIVE)
async function deleteMessage(messageId) {
    try {
        const messageElement = document.querySelector(
            `[data-message-id="${messageId}"]`
        );

        const isFileMessage =
            messageElement && messageElement.querySelector('.file-message');

        const confirmText = isFileMessage
            ? 'Are you sure you want to delete this file? The file will be permanently removed from the server.'
            : 'Are you sure you want to delete this message?';

        if (!confirm(confirmText)) return;

        const token = localStorage.getItem('token');

        const response = await fetch(`${API_BASE_URL}/messages/${messageId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || 'Failed to delete message');
        }

        const data = await response.json();

        // ❌ DO NOT UPDATE DOM HERE
        // ❌ DO NOT CALL updateDeletedMessageInUI

        // ✅ ONLY NOTIFY SERVER → SERVER NOTIFIES EVERYONE
        socket.emit('delete-message', {
            messageId,
            groupId: currentGroupId,
            deletedBy: data.deletedBy,
            newMessage: data.newMessage,
            originalMessageType: data.originalMessageType
        });

    } catch (error) {
        console.error('Delete message error:', error);
        showNotification(error.message, 'error');
    }
}


// Add group to sidebar (for real-time updates) (kept as in Block 1 for continuity)
function addGroupToSidebar(group) {
    groups.unshift(group);
    displayGroups(groups);
}

// Remove group from sidebar (kept as in Block 1 for continuity)
function removeGroupFromSidebar(groupId) {
    groups = groups.filter(g => g.id !== groupId);
    displayGroups(groups);
    if (currentGroupId === groupId) {
        clearChat();
    }
}

// Clear chat (kept as in Block 1 for continuity)
function clearChat() {
    currentGroupId = null;
    currentGroupMembers = [];
    currentGroupSuperAdminId = null;
    typingUsers = {}; // Clear typing users when chat is cleared

    const chatNameElement = document.getElementById('chat-name');
    if (chatNameElement) {
        chatNameElement.textContent = 'Select a group';
    }

    const chatMessagesElement = document.getElementById('chat-messages');
    if (chatMessagesElement) {
        chatMessagesElement.innerHTML = `
            <div class="welcome-message">
                <h3>🎉 Welcome to Group Chat!</h3>
                <p>Create a new group or select an existing group to start messaging.</p>
            </div>
        `;
    }

    // Disable input
    document.getElementById('message-input').disabled = true;
    document.getElementById('send-btn').disabled = true;
    document.getElementById('file-btn').disabled = true;

    // Hide action buttons and typing indicator
    updateChatHeaderButtons(); // Use the standard button update function
    const typingWrapper = document.getElementById('typing-indicator-wrapper');
    if (typingWrapper) {
         typingWrapper.classList.remove('typing-active');
    }

    localStorage.removeItem('chatState'); // Also remove state when chat is cleared
}

// Update last message in group list (FIXED for robustness)
function updateGroupLastMessage(groupId, lastMessage) {
    // 1. Update the groups array (State update)
    const groupIndex = groups.findIndex(g => g.id === groupId);
    if (groupIndex === -1) {
        console.warn(`Group ID ${groupId} not found in local groups list.`);
        return; // Cannot update if group is not found
    }

    groups[groupIndex].lastMessage = lastMessage;

    // 2. Reorder the list so the group with the new message appears at the top
    if (groupIndex !== 0) {
        // Remove the element from its current position
        const groupData = groups.splice(groupIndex, 1)[0];
        // Insert it at the beginning
        groups.unshift(groupData);
    }

    // 3. Re-render the entire list to reflect the new order and updated message/time
    displayGroups(groups);
    
    // 4. Re-select the active group to maintain its 'active' styling
    // This is handled inside displayGroups now via currentGroupId check, but a direct check here ensures the active class is maintained
    if (currentGroupId === groupId) {
         document.querySelector(`[data-group-id="${groupId}"]`)?.classList.add('active');
    }
}

// Save state to localStorage (kept as in Block 1 for continuity)
function saveState() {
    const state = {
        currentGroupId: currentGroupId,
        timestamp: Date.now()
    };
    localStorage.setItem('chatState', JSON.stringify(state));
}

// Restore state from localStorage (kept as in Block 1 for continuity)
function restoreState() {
    try {
        const stateData = localStorage.getItem('chatState');
        if (!stateData) return;

        const state = JSON.parse(stateData);

        // Check if state is not too old (1 hour)
        if (Date.now() - state.timestamp > 60 * 60 * 1000) {
            localStorage.removeItem('chatState');
            return;
        }

        if (state.currentGroupId && groups.some(g => g.id === state.currentGroupId)) {
            selectGroup(state.currentGroupId);
        }
    } catch (error) {
        console.error('Error restoring state:', error);
        localStorage.removeItem('chatState');
    }
}

// Logout (kept as in Block 1 for continuity)
function logout() {
    if (confirm('Are you sure you want to logout?')) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('chatState');
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';

        if (socket) {
            socket.disconnect();
        }

        window.location.href = '/login.html';
    }
}

// Handle authentication errors (kept as in Block 1 for continuity)
function handleAuthError() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('chatState');
    document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';

    if (socket) {
        socket.disconnect();
    }

    window.location.href = '/login.html';
}

// Utility functions
function scrollToBottom() {
    const messagesContainer = document.getElementById('chat-messages');
    if (messagesContainer) {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatTime(timestamp) {
    const date = new Date(timestamp);
    // Use a more descriptive time format (e.g., HH:MM)
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.innerHTML = `
        <div class="notification-content">
            <span>${escapeHtml(message)}</span>
            <button class="notification-close">&times;</button>
        </div>
    `;

    document.body.appendChild(notification);

    // Auto remove after 5 seconds
    setTimeout(() => {
        if (notification.parentNode) {
            notification.parentNode.removeChild(notification);
        }
    }, 5000);

    // Close button
    notification.querySelector('.notification-close').addEventListener('click', () => {
        if (notification.parentNode) {
            notification.parentNode.removeChild(notification);
        }
    });
}

// Make globally available for use in inline HTML handlers
window.selectGroup = selectGroup;
window.inviteUser = inviteUser;
window.toggleAdminStatus = toggleAdminStatus;
window.removeUser = removeUser;
window.deleteMessage = deleteMessage;

