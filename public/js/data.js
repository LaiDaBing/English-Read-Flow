window.ReadFlowData = {
  // 艾宾浩斯遗忘曲线间隔（单位：分钟）
  EBBINGHAUS_MINUTES: [5, 30, 720, 1440, 2880, 5760, 10080, 21600, 43200],
  STAGE_LABELS: ['新加入', '5分钟', '30分钟', '12小时', '1天', '2天', '4天', '7天', '15天', '30天+'],

  formatInterval(minutes) {
    if (minutes < 60) return `${minutes}分钟后`;
    if (minutes < 1440) return `${Math.round(minutes / 60)}小时后`;
    return `${Math.round(minutes / 1440)}天后`;
  },

  formatDueRelative(nextReviewAt) {
    const diffMs = nextReviewAt - Date.now();
    if (diffMs <= 0) return '已到期';
    const mins = Math.round(diffMs / 60000);
    if (mins < 60) return `${mins}分钟后复习`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}小时后复习`;
    return `${Math.round(hours / 24)}天后复习`;
  },

  // 根据打卡评分推进遗忘曲线阶段
  applyReviewRating(item, rating) {
    const now = Date.now();
    let stage = item.stage || 0;
    if (rating === 'forgot') {
      stage = 0;
    } else if (rating === 'fuzzy') {
      stage = Math.max(0, stage - 1);
    } else if (rating === 'known') {
      stage = Math.min(this.EBBINGHAUS_MINUTES.length, stage + 1);
    }
    const intervalMin = this.EBBINGHAUS_MINUTES[Math.min(stage, this.EBBINGHAUS_MINUTES.length - 1)];
    return {
      ...item,
      stage,
      reviewCount: (item.reviewCount || 0) + 1,
      lastReviewedAt: now,
      nextReviewAt: now + intervalMin * 60000,
      lastRating: rating
    };
  },

  // 高质量内置兜底文章（覆盖 A2 / CET-4 / CET-6 / IELTS）
  BUILTIN_ARTICLES: [
    {
      id: 'builtin_1',
      title: 'Why Small Daily Reading Habits Transform Your English Faster Than Cramming',
      source: 'ReadFlow Daily',
      category: 'education',
      level: 'CET-4',
      length: 'medium',
      isLive: false,
      wordCount: 196,
      paragraphs: [
        'Many university students prepare for the CET-4 exam by memorizing long vocabulary lists late at night. While cramming may help you remember a word for a single test, the brain quickly drops isolated facts that lack context.',
        'Language researchers suggest a much simpler approach: read one short English article every morning. When you meet an unfamiliar word inside a real news story, your memory connects it with an event, a feeling, and a sentence structure.',
        'Revisiting those same words right before you forget them makes the habit even stronger. This spacing method reduces pressure and turns passive recognition into active confidence.'
      ]
    },
    {
      id: 'builtin_2',
      title: 'Solar Batteries and Smart Grids Bring Cleaner Power to Growing Cities',
      source: 'ReadFlow Daily',
      category: 'science',
      level: 'CET-4',
      length: 'medium',
      isLive: false,
      wordCount: 184,
      paragraphs: [
        'Cities across Asia and Europe are investing heavily in solar panels and large-scale battery stations. For years, the biggest challenge of renewable energy was simple: the sun does not shine at night.',
        'Modern energy storage systems now capture extra electricity during sunny afternoons and release it when families return home in the evening. Combined with smart power grids, engineers can balance supply and demand automatically.',
        'As battery prices continue to fall, cleaner public transport and quieter neighborhoods are becoming realistic goals rather than distant dreams.'
      ]
    },
    {
      id: 'builtin_3',
      title: 'Morning Walks Without Phones Become a Popular Trend Among Young Workers',
      source: 'ReadFlow Daily',
      category: 'world',
      level: 'A2',
      length: 'short',
      isLive: false,
      wordCount: 148,
      paragraphs: [
        'Every morning at seven o’clock, more young people in big cities are going outside for a slow walk before work. The only rule is simple: keep your phone inside your pocket.',
        'Without constant messages and short videos, walkers say they notice the fresh air, green trees, and quiet streets. Many feel calmer and more focused when they arrive at their desks.',
        'Doctors agree that twenty minutes of light exercise in morning sunlight can improve both sleep quality and daily mood.'
      ]
    },
    {
      id: 'builtin_4',
      title: 'Artificial Intelligence Tools Reshape How Researchers Collaborate Across Borders',
      source: 'ReadFlow Daily',
      category: 'tech',
      level: 'CET-6',
      length: 'medium',
      isLive: false,
      wordCount: 215,
      paragraphs: [
        'International research teams once struggled with language barriers and slow translation cycles when publishing joint studies. Today, advanced AI assistants help scientists summarize complex literature, compare datasets, and draft clear English abstracts within minutes.',
        'However, editors at major academic journals emphasize that human judgment remains irreplaceable. Automated tools can accelerate routine processing, yet they cannot guarantee the originality of a hypothesis or the integrity of experimental evidence.',
        'The most productive laboratories treat technology as a disciplined partner—speeding up collaboration while preserving rigorous verification standards.'
      ]
    },
    {
      id: 'builtin_5',
      title: 'Urban Libraries Reclaim Their Role as Resilient Community Anchors',
      source: 'ReadFlow Daily',
      category: 'education',
      level: 'IELTS',
      length: 'medium',
      isLive: false,
      wordCount: 220,
      paragraphs: [
        'In an era dominated by algorithmic feeds and commercialized third places, public libraries are experiencing an unexpected renaissance. Far from being obsolete warehouses of paper, contemporary branches function as adaptable civic hubs offering free Wi-Fi, language exchanges, and quiet sanctuaries for independent study.',
        'Sociologists note that this revival reflects a deeper craving for unhurried, non-transactional spaces where citizens of diverse backgrounds coexist without pressure to spend money. When municipalities invest in well-lit reading rooms and extended evening hours, libraries quietly reinforce social cohesion.',
        'Ultimately, their enduring appeal lies in a remarkably simple promise: reliable knowledge remains accessible to everyone.'
      ]
    }
  ]
};
