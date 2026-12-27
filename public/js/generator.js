// 无 API Key 模式下使用的智能遗忘曲线文章合成引擎
window.ReadFlowGenerator = {
  pickTopic(topic) {
    const list = ['news', 'tech', 'campus', 'culture'];
    if (!topic || topic === 'random') {
      return list[Math.floor(Math.random() * list.length)];
    }
    return topic;
  },

  formatWordSlot(word) {
    return word;
  },

  // 根据难度生成不同风格的衔接句
  buildSentencesForWords(words, level, topic) {
    const leadFrames = {
      A2: [
        (w) => `In our daily life, we often hear people talk about ${w}.`,
        (w) => `Today, a short report helped me notice the meaning of ${w}.`,
        (w) => `My teacher said that understanding ${w} is very useful.`,
        (w) => `When I walked through the street, I thought of ${w} again.`,
        (w) => `Good habits help us remember ${w} in a clear and easy way.`,
        (w) => `Many friends shared simple stories about ${w} after class.`,
        (w) => `Even a small change can bring ${w} into our routine.`,
        (w) => `At the end of the day, ${w} felt much easier to use.`
      ],
      'CET-4': [
        (w) => `During a recent discussion, several speakers highlighted how ${w} affects everyday decisions.`,
        (w) => `A popular online article explained that paying attention to ${w} can lead to practical progress.`,
        (w) => `For many college students, learning to deal with ${w} has become an important part of personal growth.`,
        (w) => `Reporters noticed that local communities are taking a closer look at ${w} this season.`,
        (w) => `When facing busy schedules, people who understand ${w} tend to stay calmer and more organized.`,
        (w) => `Instead of ignoring small clues, researchers encourage us to connect ${w} with real-life examples.`,
        (w) => `Over the past few months, interest in ${w} has grown steadily among young readers.`,
        (w) => `As a result, building a clear sense of ${w} helps turn daily reading into lasting memory.`
      ],
      'CET-6': [
        (w) => `Industry observers argue that ${w} is gradually reshaping long-standing expectations across society.`,
        (w) => `Rather than treating ${w} as an isolated issue, analysts link it to broader shifts in public habits.`,
        (w) => `Recent survey findings reveal a noticeable link between consistent planning and ${w}.`,
        (w) => `Critics and supporters alike admit that overlooking ${w} may create avoidable challenges later.`,
        (w) => `In conversations with university mentors, the role of ${w} emerged as a recurring theme.`,
        (w) => `What makes ${w} particularly compelling is how naturally it connects theory with everyday practice.`,
        (w) => `By examining real case studies, learners can grasp the subtle nuances behind ${w}.`,
        (w) => `Ultimately, adapting thoughtfully to ${w} requires both curiosity and steady discipline.`
      ],
      IELTS: [
        (w) => `Contemporary commentators increasingly frame ${w} as a defining factor in sustainable progress.`,
        (w) => `Empirical observations suggest that communities attentive to ${w} demonstrate stronger adaptability.`,
        (w) => `Despite competing priorities, policymakers cannot afford to underestimate the implications of ${w}.`,
        (w) => `A closer inspection reveals that ${w} intersects with economic stability, education, and civic trust.`,
        (w) => `Rather than yielding to short-term distractions, thoughtful institutions evaluate ${w} with patience.`,
        (w) => `The renewed debate surrounding ${w} underscores how rapidly public expectations continue to evolve.`,
        (w) => `Seen through a broader lens, ${w} offers a useful benchmark for measuring long-term resilience.`,
        (w) => `Consequently, integrating ${w} into informed reflection elevates both comprehension and expression.`
      ]
    };

    const frames = leadFrames[level] || leadFrames['CET-4'];
    // 洗牌句式避免每次重复
    const shuffled = [...frames].sort(() => Math.random() - 0.5);
    return words.map((w, idx) => shuffled[idx % shuffled.length](w));
  },

  generate({ words, level = 'CET-4', length = 'medium', topic = 'random' }) {
    const cleanWords = words
      .map((w) => (typeof w === 'string' ? w : w.word))
      .filter(Boolean);

    const chosenTopic = this.pickTopic(topic);

    const headers = {
      news: {
        title: `Daily Observation: Connecting ${cleanWords.slice(0, 2).join(' and ')} in Modern Life`,
        intro: {
          A2: 'This morning, many people are reading short news stories about how our world is changing. Small ideas from everyday life often teach us the most useful lessons.',
          'CET-4': 'In today’s fast-moving news cycle, readers often come across ideas that feel unfamiliar at first glance. Yet when we slow down and connect them with daily experience, complex topics become surprisingly clear.',
          'CET-6': 'Beneath the surface of daily headlines lies a network of subtle trends shaping how citizens work, learn, and communicate. Examining these themes together reveals patterns that quick scrolling easily misses.',
          IELTS: 'Amidst the constant acceleration of contemporary news, discerning patterns requires stepping back from isolated events. When seemingly distinct concepts are placed in dialogue, a more coherent narrative emerges.'
        },
        outro: {
          A2: 'Reading a little English every morning helps these words stay in your mind for a long time.',
          'CET-4': 'By revisiting these key expressions inside a complete story today, you give your memory a stronger anchor before the next review cycle.',
          'CET-6': 'Reviewing vocabulary inside cohesive prose reinforces both recall and nuance, turning fleeting recognition into reliable mastery.',
          IELTS: 'Re-encountering targeted lexis within structured argument exemplifies the power of spaced retrieval in acquiring enduring fluency.'
        }
      },
      tech: {
        title: `Tech Pulse: Exploring Ideas Around ${cleanWords[0] || 'Innovation'}`,
        intro: {
          A2: 'Technology changes our phones, schools, and homes every year. A new blog post this week reminded young readers to stay curious and keep learning.',
          'CET-4': 'Digital tools are quietly changing how students study, work, and share ideas with friends around the world. This week’s tech digest highlights several concepts worth keeping in mind.',
          'CET-6': 'As intelligent software integrates into everyday workflows, understanding the vocabulary behind emerging trends enables smarter decisions and clearer communication.',
          IELTS: 'Rapid technological convergence invites continuous reassessment of familiar habits, urging learners to balance efficiency with thoughtful scrutiny.'
        },
        outro: {
          A2: 'Technology works best when it helps us learn step by step and feel confident.',
          'CET-4': 'Whether you read on a laptop or a notebook, consistent practice turns unfamiliar words into tools you can use naturally.',
          'CET-6': 'Ultimately, thoughtful adoption of digital habits—paired with deliberate review—delivers lasting intellectual returns.',
          IELTS: 'When innovation is guided by human judgment and sustained reflection, progress remains both equitable and durable.'
        }
      },
      campus: {
        title: `Campus Note: What a Study Group Learned About ${cleanWords[0] || 'Growth'}`,
        intro: {
          A2: 'Last Friday, a small group of college friends met in the library to read English together. They wrote down new words in a notebook and tried to make a story.',
          'CET-4': 'In a quiet corner of the university library, a group of students preparing for CET-4 discovered that turning vocabulary into a short story worked much better than silent memorization.',
          'CET-6': 'During a late-afternoon seminar, undergraduates debated how habits formed on campus carry over into future careers, weaving newly learned expressions naturally into their notes.',
          IELTS: 'Academic inquiry thrives when learners transform passive exposure into active synthesis, constructing original narratives that test comprehension under realistic conditions.'
        },
        outro: {
          A2: 'Before leaving the library, everyone smiled because the new words felt like old friends.',
          'CET-4': 'They closed their notebooks feeling much more confident—ready to meet the next reading challenge tomorrow morning.',
          'CET-6': 'Such collaborative reflection demonstrates that sustainable language learning depends less on cramming and more on timely reinforcement.',
          IELTS: 'Through deliberate iteration and contextual engagement, intimidating terminology gradually crystallizes into effortless expression.'
        }
      },
      culture: {
        title: `City & Culture: Reflections on ${cleanWords[0] || 'Everyday Stories'}`,
        intro: {
          A2: 'Walking through a new neighborhood is a great way to learn about culture. Every café, bookshop, and park has a small story waiting to be noticed.',
          'CET-4': 'Cities are full of small details that reflect how people live, rest, and connect with one another. On a relaxed weekend walk, several ordinary moments sparked thoughtful conversation.',
          'CET-6': 'Cultural observation begins with curiosity—noticing the subtle rituals of public spaces and interpreting how tradition interacts with modern urban life.',
          IELTS: 'Urban landscapes operate as living archives where heritage and innovation continuously negotiate space, offering fertile ground for nuanced reflection.'
        },
        outro: {
          A2: 'Traveling with open eyes and an open mind makes every day feel fresh and interesting.',
          'CET-4': 'Taking a moment to reflect on what we read helps connect language with real sights, sounds, and feelings.',
          'CET-6': 'In this way, everyday curiosity bridges the gap between textbook vocabulary and authentic cultural appreciation.',
          IELTS: 'Ultimately, attentive reading cultivates both linguistic precision and a deeper sensitivity to the communities around us.'
        }
      }
    };

    const pack = headers[chosenTopic] || headers.news;
    const midSentences = this.buildSentencesForWords(cleanWords, level, chosenTopic);

    const paragraphs = [];
    paragraphs.push(pack.intro[level] || pack.intro['CET-4']);

    // 分组组成流畅自然段
    const chunkSize = length === 'short' ? 3 : length === 'long' ? 2 : 3;
    for (let i = 0; i < midSentences.length; i += chunkSize) {
      paragraphs.push(midSentences.slice(i, i + chunkSize).join(' '));
    }

    // 长篇额外补充一段过渡与深化，让篇幅更充实
    if (length === 'long') {
      const bridge = cleanWords.length > 0
        ? `Looking back at the words ${cleanWords.slice(0, Math.min(4, cleanWords.length)).join(', ')}, you may notice how closely they support one another inside a single theme. Practicing them together builds stronger neural connections than reviewing each entry in isolation.`
        : 'Taking a few extra minutes to summarize the main idea in your own words strengthens both reading speed and long-term retention.';
      paragraphs.push(bridge);
    }

    paragraphs.push(pack.outro[level] || pack.outro['CET-4']);

    const fullText = paragraphs.join(' ');
    const wc = (fullText.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []).length;

    return {
      id: `review_${Date.now()}`,
      title: pack.title,
      source: '遗忘曲线定制生成',
      category: chosenTopic,
      level,
      length,
      isLive: false,
      isReview: true,
      targetWords: cleanWords.map((w) => w.toLowerCase()),
      paragraphs,
      wordCount: wc,
      publishedAt: new Date().toLocaleString('zh-CN', { hour12: false })
    };
  }
};
