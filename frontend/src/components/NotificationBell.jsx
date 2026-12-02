import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, CheckCheck, X, RefreshCw, LogIn } from 'lucide-react'
import { api, errorMessage, getToken } from '../lib/api'
import './NotificationBell.css'

export default function NotificationBell({ user, onOpenLogin, onNavigate }) {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const containerRef = useRef(null)

  const [retryCount, setRetryCount] = useState(0)
  const [isRouteUnavailable, setIsRouteUnavailable] = useState(false)

  const fetchNotifications = useCallback(async (isSilent = false) => {
    const token = getToken()
    if (!token) {
      setNotifications([])
      setUnreadCount(0)
      setError('')
      setLoading(false)
      setIsRouteUnavailable(false)
      return
    }

    if (!isSilent) setLoading(true)
    setError('')
    try {
      const data = await api.get('/notifications?limit=20')
      setNotifications(data.notifications || [])
      setUnreadCount(Number(data.unreadCount) || 0)
      setRetryCount(0)
      setIsRouteUnavailable(false)
    } catch (err) {
      if (err.status === 401) {
        setNotifications([])
        setUnreadCount(0)
        setError('')
        setIsRouteUnavailable(false)
      } else if (err.status === 404 || err.message?.includes('Route not found')) {
        setIsRouteUnavailable(true)
        setError('Notification service is currently unavailable. Please check back later.')
      } else {
        setIsRouteUnavailable(false)
        setError(errorMessage(err) || 'Failed to load notifications. Please try again.')
      }
    } finally {
      if (!isSilent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (user) {
      fetchNotifications(false)
    } else {
      setNotifications([])
      setUnreadCount(0)
      setError('')
    }
  }, [user, fetchNotifications])

  useEffect(() => {
    if (!user) return

    const handleFocus = () => fetchNotifications(true)
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [user, fetchNotifications])

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev
      if (next && user) {
        fetchNotifications(true)
      }
      return next
    })
  }

  const handleMarkAsRead = async (id, isRead) => {
    if (isRead || !id) return
    try {
      await api.patch(`/notifications/${id}/read`)
      setNotifications((prev) =>
        prev.map((n) => ((n.id === id || n._id === id) ? { ...n, isRead: true } : n))
      )
      setUnreadCount((prev) => Math.max(0, prev - 1))
    } catch (err) {
      console.error('Failed to mark notification as read:', err)
    }
  }

  const handleItemClick = (notification) => {
    const itemId = notification.id || notification._id
    handleMarkAsRead(itemId, notification.isRead)
    setOpen(false)
    if (onNavigate) {
      onNavigate(notification)
    }
  }

  const handleMarkAllAsRead = async () => {
    try {
      await api.patch('/notifications/read-all')
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
      setUnreadCount(0)
    } catch (err) {
      console.error('Failed to mark all notifications as read:', err)
    }
  }

  const formatTime = (dateStr) => {
    if (!dateStr) return ''
    const date = new Date(dateStr)
    const now = new Date()
    const diffMs = now - date
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 1) return 'Just now'
    if (diffMins < 60) return `${diffMins}m ago`
    const diffHours = Math.floor(diffMins / 60)
    if (diffHours < 24) return `${diffHours}h ago`
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  }

  return (
    <div className="cust-notif-anchor" ref={containerRef}>
      <button
        type="button"
        className={`icon-button cust-notif-btn${open ? ' is-active' : ''}`}
        onClick={handleToggle}
        aria-label="Notifications"
        aria-expanded={open}
      >
        <Bell size={19} strokeWidth={1.8} />
        {unreadCount > 0 && (
          <span className="cust-notif-badge" aria-label={`${unreadCount} unread notifications`}>
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section className="cust-notif-popover" aria-label="Notifications popover">
          <div className="cust-notif-header">
            <div className="cust-notif-title-group">
              <h4>Notifications</h4>
              {unreadCount > 0 && (
                <span className="cust-notif-unread-count">{unreadCount} new</span>
              )}
            </div>

            <div className="cust-notif-header-actions">
              {unreadCount > 0 && user && (
                <button
                  type="button"
                  className="cust-notif-mark-all"
                  onClick={handleMarkAllAsRead}
                  title="Mark all notifications as read"
                >
                  <CheckCheck size={14} />
                  Mark all as read
                </button>
              )}
              <button
                type="button"
                className="cust-notif-close"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="cust-notif-body">
            {!user ? (
              <div className="cust-notif-state cust-notif-logged-out">
                <p>Please log in to see your updates and notifications.</p>
                {onOpenLogin && (
                  <button
                    type="button"
                    className="cust-notif-login-btn"
                    onClick={() => {
                      setOpen(false)
                      onOpenLogin()
                    }}
                  >
                    <LogIn size={14} />
                    Log in
                  </button>
                )}
              </div>
            ) : loading && notifications.length === 0 ? (
              <div className="cust-notif-state cust-notif-loading">
                <span className="cust-notif-spinner" aria-hidden="true" />
                <p>Loading notifications…</p>
              </div>
            ) : error && notifications.length === 0 ? (
              <div className="cust-notif-state cust-notif-error">
                <p>{error}</p>
                {isRouteUnavailable ? (
                  retryCount < 2 ? (
                    <button
                      type="button"
                      className="cust-notif-retry-btn"
                      onClick={() => {
                        setRetryCount((prev) => prev + 1)
                        fetchNotifications(false)
                      }}
                    >
                      <RefreshCw size={13} />
                      Retry
                    </button>
                  ) : (
                    <p style={{ fontSize: '11px', color: '#9e9188', margin: '4px 0 0' }}>
                      Service temporarily unavailable. Please try again later.
                    </p>
                  )
                ) : retryCount < 3 ? (
                  <button
                    type="button"
                    className="cust-notif-retry-btn"
                    onClick={() => {
                      setRetryCount((prev) => prev + 1)
                      fetchNotifications(false)
                    }}
                  >
                    <RefreshCw size={13} />
                    Try Again
                  </button>
                ) : (
                  <p style={{ fontSize: '11px', color: '#9e9188', margin: '4px 0 0' }}>
                    Maximum retries reached. Please refresh the page.
                  </p>
                )}
              </div>
            ) : notifications.length === 0 ? (
              <div className="cust-notif-state cust-notif-empty">
                <p>You&apos;re all caught up.</p>
              </div>
            ) : (
              <ul className="cust-notif-list">
                {notifications.map((n) => {
                  const itemId = n.id || n._id
                  return (
                    <li
                      key={itemId || Math.random()}
                      className={`cust-notif-item${n.isRead ? '' : ' is-unread'}`}
                      onClick={() => handleItemClick(n)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleItemClick(n)
                        }
                      }}
                    >
                      <div className="cust-notif-item-body">
                        <div className="cust-notif-item-top">
                          <strong className="cust-notif-item-title">{n.title}</strong>
                          <time className="cust-notif-item-time" dateTime={n.createdAt}>
                            {formatTime(n.createdAt)}
                          </time>
                        </div>
                        <p className="cust-notif-item-message">{n.message}</p>
                      </div>
                      {!n.isRead && <span className="cust-notif-unread-dot" aria-label="Unread" />}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

