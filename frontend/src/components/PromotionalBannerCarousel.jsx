import React, { useState, useEffect, useRef, useCallback } from 'react'
import { ChevronLeft, ChevronRight, Sparkles, ArrowRight } from 'lucide-react'
import './PromotionalBannerCarousel.css'

// Slides use only existing curated jewellery images from the project.
// Image 1: Diamond solitaire fine jewellery (from FALLBACK_PRODUCT_IMAGE in App.jsx)
// Image 2: Delicate artisan gold jewellery (from story section in App.jsx)
const DEFAULT_PROMO_SLIDES = [
  {
    id: 'promo-1',
    badge: 'VARNIKA EXCLUSIVES',
    headline: 'Jewellery that makes',
    headlineEmphasis: 'every moment radiant.',
    description: 'Discover timeless designs crafted for your special moments.',
    ctaText: 'EXPLORE COLLECTION',
    ctaLink: '#shop',
    image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=1400&q=85',
    imageAlt: 'Brilliant diamond solitaire ring on dark surface',
  },
  {
    id: 'promo-2',
    badge: 'ARTISAN ATELIER',
    headline: 'Pure elegance in',
    headlineEmphasis: 'every delicate detail.',
    description: 'Thoughtful creations, made to mark the little moments and unforgettable celebrations.',
    ctaText: 'DISCOVER PIECES',
    ctaLink: '#shop',
    image: 'https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=1400&q=85',
    imageAlt: 'Handcrafted gold jewellery artisan piece',
  },
]

export default function PromotionalBannerCarousel({ slides = DEFAULT_PROMO_SLIDES }) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const [touchStartX, setTouchStartX] = useState(null)
  const timerRef = useRef(null)
  const carouselRef = useRef(null)

  const slideCount = slides.length
  const hasMultipleSlides = slideCount > 1

  // Go to next slide
  const handleNext = useCallback(() => {
    if (!hasMultipleSlides) return
    setCurrentIndex((prev) => (prev + 1) % slideCount)
  }, [hasMultipleSlides, slideCount])

  // Go to previous slide
  const handlePrev = useCallback(() => {
    if (!hasMultipleSlides) return
    setCurrentIndex((prev) => (prev - 1 + slideCount) % slideCount)
  }, [hasMultipleSlides, slideCount])

  // Select specific slide
  const goToSlide = useCallback((index) => {
    setCurrentIndex(index)
  }, [])

  // Automatic rotation: auto-advances every 6.5s, pauses on interaction or when reduced motion is preferred
  useEffect(() => {
    if (!hasMultipleSlides || isPaused) return

    // Check prefers-reduced-motion
    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReducedMotion) return

    timerRef.current = setInterval(() => {
      handleNext()
    }, 6500)

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [hasMultipleSlides, isPaused, handleNext])

  // Keyboard navigation
  const handleKeyDown = (e) => {
    if (!hasMultipleSlides) return
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      handlePrev()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      handleNext()
    }
  }

  // Touch swipe support for mobile
  const handleTouchStart = (e) => {
    setTouchStartX(e.touches[0].clientX)
    setIsPaused(true)
  }

  const handleTouchEnd = (e) => {
    if (touchStartX === null) return
    const touchEndX = e.changedTouches[0].clientX
    const diffX = touchStartX - touchEndX
    if (Math.abs(diffX) > 45) {
      if (diffX > 0) {
        handleNext()
      } else {
        handlePrev()
      }
    }
    setTouchStartX(null)
    setIsPaused(false)
  }

  // Handle CTA navigation smoothly
  const handleCtaClick = (e, link) => {
    if (link.startsWith('#')) {
      const targetEl = document.querySelector(link)
      if (targetEl) {
        e.preventDefault()
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }
  }

  return (
    <section
      className="promo-carousel-wrapper"
      aria-label="Promotional Jewellery Showcase"
      ref={carouselRef}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      onKeyDown={handleKeyDown}
      tabIndex={0}
    >
      <div
        className="promo-banner-container"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="promo-slides-track"
          style={{
            transform: `translateX(-${currentIndex * 100}%)`,
          }}
        >
          {slides.map((slide, index) => {
            const isActive = index === currentIndex
            return (
              <div
                key={slide.id || index}
                className={`promo-slide ${isActive ? 'is-active' : ''}`}
                aria-hidden={!isActive}
                role="group"
                aria-roledescription="slide"
                aria-label={`${index + 1} of ${slideCount}: ${slide.headline} ${slide.headlineEmphasis || ''}`}
              >
                {/* Visual Image Layer with Preload-friendly rendering */}
                <div className="promo-image-layer">
                  <img
                    src={slide.image}
                    alt={slide.imageAlt || 'Jewellery showcase'}
                    className="promo-slide-img"
                    loading={index === 0 ? 'eager' : 'lazy'}
                  />
                  <div className="promo-gradient-left" aria-hidden="true" />
                  <div className="promo-gradient-vignette" aria-hidden="true" />
                  <div className="promo-accent-glow" aria-hidden="true" />
                </div>

                {/* Content Overlay */}
                <div className="promo-content-layer">
                  <div className="promo-badge-wrap">
                    <span className="promo-badge">
                      <Sparkles size={11} className="promo-badge-icon" />
                      <span>{slide.badge}</span>
                    </span>
                  </div>

                  <h2 className="promo-headline">
                    {slide.headline}{' '}
                    {slide.headlineEmphasis && (
                      <em className="promo-headline-emphasis">{slide.headlineEmphasis}</em>
                    )}
                  </h2>

                  {slide.description && (
                    <p className="promo-description">{slide.description}</p>
                  )}

                  <div className="promo-cta-wrap">
                    <a
                      href={slide.ctaLink || '#shop'}
                      className="promo-cta-btn"
                      onClick={(e) => handleCtaClick(e, slide.ctaLink || '#shop')}
                    >
                      <span>{slide.ctaText || 'EXPLORE COLLECTION'}</span>
                      <ArrowRight size={14} className="promo-cta-arrow" />
                    </a>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Previous and Next Arrow Buttons */}
        {hasMultipleSlides && (
          <>
            <button
              type="button"
              className="promo-nav-btn promo-nav-prev"
              onClick={handlePrev}
              aria-label="Previous promotional slide"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="promo-nav-btn promo-nav-next"
              onClick={handleNext}
              aria-label="Next promotional slide"
            >
              <ChevronRight size={20} />
            </button>
          </>
        )}
      </div>

      {/* Navigation Indicators below the banner */}
      {hasMultipleSlides && (
        <div
          className="promo-indicators-wrap"
          role="tablist"
          aria-label="Promotional banner slide indicators"
        >
          {slides.map((slide, index) => {
            const isActive = index === currentIndex
            return (
              <button
                key={`indicator-${slide.id || index}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Go to slide ${index + 1}: ${slide.badge}`}
                className={`promo-indicator-dot ${isActive ? 'is-active' : ''}`}
                onClick={() => goToSlide(index)}
              >
                <span className="promo-indicator-fill" />
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
