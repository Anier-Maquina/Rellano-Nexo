    const adsScroll = { pos: 0, hover: false, last: 0, speed: 36 };

    function adsViewport() { return document.getElementById('demo-ads-viewport'); }

    function tickDemoAds(now) {
      const viewport = adsViewport();
      const half = viewport.scrollWidth / 2;
      const dt = Math.min(now - adsScroll.last, 100) / 1000;
      adsScroll.last = now;
      if (Math.abs(viewport.scrollLeft - adsScroll.pos) > 3) adsScroll.pos = viewport.scrollLeft;
      if (!adsScroll.hover && !document.getElementById('ad-dialog').open && !document.getElementById('ad-publish-dialog').open && half > 0) {
        adsScroll.pos += adsScroll.speed * dt;
        if (adsScroll.pos >= half) adsScroll.pos -= half;
        viewport.scrollLeft = adsScroll.pos;
      }
      requestAnimationFrame(tickDemoAds);
    }

    function scrollServices(direction) {
      const carousel = document.getElementById('mobile-ads-carousel');
      carousel.scrollBy({ left: direction * carousel.clientWidth * 0.8, behavior: 'smooth' });
    }

    function scrollSponsors(button, direction) {
      const carousel = button.closest('.sponsor-carousel').querySelector('.sponsor-items');
      carousel.scrollBy({ left: direction * carousel.clientWidth * 0.8, behavior: 'smooth' });
    }

