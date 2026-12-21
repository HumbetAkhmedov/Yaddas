(function () {
  "use strict";

  const STORAGE_KEY = "yaddas.quiz.v1";
  const THEME_KEY = "yaddas.theme.v1";
  const INSTALL_PROMPT_KEY = "yaddas.install-prompted";
  const QUESTION_SECONDS = 60;
  const LETTERS = ["A", "B", "C", "D"];
  const allQuestions = Array.isArray(window.QUESTIONS) ? window.QUESTIONS : [];
  const theoryQuestions = Array.isArray(window.THEORY_QUESTIONS) ? window.THEORY_QUESTIONS : [];
  const SUBJECT_NAMES = {
    multiculturalism: "Multikulturalizm",
    "civil-defense": "Mülki müdafiə"
  };
  const SUBJECT_IDS = Object.keys(SUBJECT_NAMES);
  const elements = {
    categoryScreen: document.getElementById("category-screen"),
    quizScreen: document.getElementById("quiz-screen"),
    scoreboard: document.getElementById("scoreboard"),
    categoryButtons: [...document.querySelectorAll(".category-button")],
    categoryCorrectCounts: [...document.querySelectorAll("[data-category-correct]")],
    categoryWrongCounts: [...document.querySelectorAll("[data-category-wrong]")],
    categoryBack: document.getElementById("category-back"),
    subjectLabel: document.getElementById("subject-label"),
    questionText: document.getElementById("question-text"),
    questionCounter: document.getElementById("question-counter"),
    timer: document.getElementById("timer"),
    timerProgress: document.getElementById("timer-progress"),
    timerValue: document.getElementById("timer-value"),
    optionsList: document.getElementById("options-list"),
    feedback: document.getElementById("feedback"),
    feedbackSymbol: document.getElementById("feedback-symbol"),
    feedbackText: document.getElementById("feedback-text"),
    nextButton: document.getElementById("next-button"),
    correctCount: document.getElementById("correct-count"),
    wrongCount: document.getElementById("wrong-count"),
    statsCorrectCount: document.getElementById("stats-correct-count"),
    statsWrongCount: document.getElementById("stats-wrong-count"),
    statsTotal: document.getElementById("stats-total"),
    accuracyBadge: document.getElementById("accuracy-badge"),
    accuracyBar: document.getElementById("accuracy-bar"),
    mistakesList: document.getElementById("mistakes-list"),
    emptyMistakes: document.getElementById("empty-mistakes"),
    resetButton: document.getElementById("reset-button"),
    statsToggle: document.getElementById("stats-toggle"),
    statsClose: document.getElementById("stats-close"),
    statsDialog: document.getElementById("stats-dialog"),
    questionsToggle: document.getElementById("questions-toggle"),
    questionsClose: document.getElementById("questions-close"),
    questionsDialog: document.getElementById("questions-dialog"),
    questionSearch: document.getElementById("question-search"),
    questionSubjectFilter: document.getElementById("question-subject-filter"),
    questionsResults: document.getElementById("questions-results"),
    questionsList: document.getElementById("questions-list"),
    installDialog: document.getElementById("install-dialog"),
    installMessage: document.getElementById("install-message"),
    installAccept: document.getElementById("install-accept"),
    installDismiss: document.getElementById("install-dismiss"),
    themeToggle: document.getElementById("theme-toggle"),
    toast: document.getElementById("toast")
  };
  let state = loadState();
  let questions = [];
  let currentQuestion = null;
  let currentSubject = null;
  let deferredInstallPrompt = null;
  let previousQuestionId = null;
  let secondsLeft = QUESTION_SECONDS;
  let timerId = null;
  let toastId = null;
  let questionsRenderTimeout = null;
  let questionsRendered = false;
  let installPromptShown = false;

  function makeSubjectStats() {
    return { attempts: 0, correct: 0, wrong: 0, streak: 0, bestStreak: 0, mistakes: {} };
  }

  function makeInitialState() {
    const weights = {};
    for (const question of allQuestions) weights[question.id] = Number.isFinite(question.weight) ? question.weight : 1;
    const subjects = {};
    for (const subject of SUBJECT_IDS) subjects[subject] = makeSubjectStats();
    return { weights, subjects };
  }

  function loadState() {
    const initial = makeInitialState();
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!saved || typeof saved !== "object") return initial;
      const validNumber = (value) => Number.isInteger(value) && value >= 0;
      if (!saved.weights || typeof saved.weights !== "object") return initial;

      for (const question of allQuestions) {
        const weight = Number(saved.weights[question.id]);
        initial.weights[question.id] = Number.isFinite(weight)
          ? Math.max(0.05, Math.min(5, weight))
          : 1;
      }
      for (const subject of SUBJECT_IDS) {
        const savedStats = saved.subjects?.[subject];
        if (!savedStats || !validNumber(savedStats.attempts) ||
            !validNumber(savedStats.correct) || !validNumber(savedStats.wrong) ||
            !validNumber(savedStats.streak) || !validNumber(savedStats.bestStreak) ||
            savedStats.correct + savedStats.wrong !== savedStats.attempts ||
            !savedStats.mistakes || typeof savedStats.mistakes !== "object") continue;
        const stats = initial.subjects[subject];
        stats.attempts = savedStats.attempts;
        stats.correct = savedStats.correct;
        stats.wrong = savedStats.wrong;
        stats.streak = savedStats.streak;
        stats.bestStreak = savedStats.bestStreak;
        for (const question of allQuestions.filter((item) => item.subject === subject)) {
          const mistakes = Number(savedStats.mistakes[question.id]);
          if (Number.isInteger(mistakes) && mistakes > 0) stats.mistakes[question.id] = mistakes;
        }
      }
      return initial;
    } catch (error) {
      showStorageError("Yaddaş məlumatlarını oxumaq mümkün olmadı.");
      return initial;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      showStorageError("Brauzer yaddaşı doludur və ya əlçatan deyil. Məlumatlar saxlanmaya bilər.");
    }
  }

  function showStorageError(message) {
    window.setTimeout(() => showToast(message), 0);
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("is-visible");
    window.clearTimeout(toastId);
    toastId = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 4000);
  }

  function selectQuestion() {
    if (questions.length === 0) return null;
    let candidates = questions.filter((question) => question.id !== previousQuestionId);
    if (candidates.length === 0) candidates = questions;
    const totalWeight = candidates.reduce((total, question) => total + state.weights[question.id], 0);
    let draw = Math.random() * totalWeight;
    for (const question of candidates) {
      draw -= state.weights[question.id];
      if (draw < 0) return question;
    }
    return candidates[candidates.length - 1];
  }

  function chooseSubject(subject) {
    const bank = allQuestions.filter((question) => question.subject === subject);
    if (bank.length === 0) {
      showToast("Bu mövzu üçün sual əlavə edilməyib.");
      return;
    }
    questions = bank;
    currentSubject = subject;
    previousQuestionId = null;
    elements.scoreboard.hidden = false;
    elements.statsToggle.hidden = false;
    elements.subjectLabel.textContent = SUBJECT_NAMES[subject];
    elements.categoryScreen.hidden = true;
    elements.quizScreen.hidden = false;
    updateStats();
    startQuestion();
  }

  function showCategories() {
    window.clearInterval(timerId);
    currentQuestion = null;
    questions = [];
    currentSubject = null;
    elements.scoreboard.hidden = true;
    elements.statsToggle.hidden = true;
    elements.quizScreen.hidden = true;
    elements.categoryScreen.hidden = false;
    updateStats();
  }

  function startQuestion() {
    window.clearInterval(timerId);
    currentQuestion = selectQuestion();
    if (!currentQuestion) {
      elements.questionText.textContent = "Sual bazası boşdur.";
      elements.optionsList.replaceChildren();
      elements.timerValue.textContent = "—";
      elements.timer.setAttribute("aria-label", "Sual yoxdur");
      return;
    }
    previousQuestionId = currentQuestion.id;
    secondsLeft = QUESTION_SECONDS;
    elements.questionText.textContent = currentQuestion.question;
    elements.questionCounter.innerHTML = `SUAL <strong>${String(state.subjects[currentSubject].attempts + 1).padStart(2, "0")}</strong>`;
    elements.feedback.hidden = true;
    elements.feedback.classList.remove("is-wrong");
    elements.timer.classList.remove("is-low");
    updateTimer();
    renderOptions();
    timerId = window.setInterval(() => {
      secondsLeft -= 1;
      updateTimer();
      if (secondsLeft <= 0) submitAnswer(null, true);
    }, 1000);
  }

  function renderOptions() {
    const buttons = currentQuestion.options.map((option, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "option-button";
      button.setAttribute("aria-label", `${LETTERS[index]}: ${option}`);
      button.innerHTML = `<span class="option-letter">${LETTERS[index]}</span><span class="option-text"></span><svg class="option-mark" viewBox="0 0 20 20" fill="none" aria-hidden="true"></svg>`;
      button.querySelector(".option-text").textContent = option;
      button.addEventListener("click", () => submitAnswer(index, false));
      return button;
    });
    elements.optionsList.replaceChildren(...buttons);
  }

  function updateTimer() {
    elements.timerValue.textContent = String(secondsLeft);
    elements.timerProgress.style.strokeDashoffset = String(100.53 * (1 - secondsLeft / QUESTION_SECONDS));
    elements.timer.setAttribute("aria-label", `${secondsLeft} saniyə qalıb`);
    elements.timer.classList.toggle("is-low", secondsLeft <= 10);
  }

  function submitAnswer(selectedIndex, timedOut) {
    if (!currentQuestion || elements.feedback.hidden === false) return;
    window.clearInterval(timerId);
    const isCorrect = selectedIndex === currentQuestion.correctIndex;
    const stats = state.subjects[currentSubject];
    stats.attempts += 1;
    if (isCorrect) {
      stats.correct += 1;
      stats.streak += 1;
      stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
      state.weights[currentQuestion.id] = Math.max(0.05, state.weights[currentQuestion.id] * 0.2);
    } else {
      stats.wrong += 1;
      stats.streak = 0;
      stats.mistakes[currentQuestion.id] = (stats.mistakes[currentQuestion.id] || 0) + 1;
      state.weights[currentQuestion.id] = Math.min(5, state.weights[currentQuestion.id] * 1.2);
    }
    markAnswers(selectedIndex);
    elements.feedback.hidden = false;
    elements.feedback.classList.toggle("is-wrong", !isCorrect);
    elements.feedbackSymbol.textContent = isCorrect ? "✓" : "!";
    elements.feedbackText.textContent = timedOut
      ? "Vaxt bitdi. Düzgün cavab yaşıl rənglə göstərilib."
      : isCorrect ? "Düz cavab! Belə davam et." : "Bu dəfə alınmadı. Düzgün cavab yaşıl rənglə göstərilib.";
    updateStats();
    saveState();
  }

  function markAnswers(selectedIndex) {
    const buttons = [...elements.optionsList.querySelectorAll(".option-button")];
    buttons.forEach((button, index) => {
      button.disabled = true;
      if (index === currentQuestion.correctIndex) {
        button.classList.add("is-correct");
        button.querySelector(".option-mark").innerHTML = '<path d="m4 10.5 4 4L16.5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
      } else if (index === selectedIndex) {
        button.classList.add("is-wrong");
        button.querySelector(".option-mark").innerHTML = '<path d="m6 6 8 8m0-8-8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
      }
    });
  }

  function updateStats() {
    const stats = currentSubject ? state.subjects[currentSubject] : makeSubjectStats();
    for (const element of elements.categoryCorrectCounts) {
      element.textContent = String(state.subjects[element.dataset.categoryCorrect].correct);
    }
    for (const element of elements.categoryWrongCounts) {
      element.textContent = String(state.subjects[element.dataset.categoryWrong].wrong);
    }
    const accuracy = stats.attempts === 0 ? 0 : Math.round((stats.correct / stats.attempts) * 100);
    elements.correctCount.textContent = String(stats.correct);
    elements.wrongCount.textContent = String(stats.wrong);
    elements.statsCorrectCount.textContent = String(stats.correct);
    elements.statsWrongCount.textContent = String(stats.wrong);
    elements.statsTotal.textContent = String(stats.attempts);
    elements.accuracyBadge.textContent = `${accuracy}% dəqiqlik`;
    elements.accuracyBar.style.width = `${accuracy}%`;

    const rankedMistakes = Object.entries(stats.mistakes)
      .filter(([id, count]) => Number.isInteger(count) && count > 0 && allQuestions.some((question) => question.id === id))
      .sort((left, right) => right[1] - left[1])
      .slice(0, 3);
    elements.mistakesList.replaceChildren(...rankedMistakes.map(([id, count], index) => {
      const question = allQuestions.find((item) => item.id === id);
      const item = document.createElement("li");
      item.className = "mistake-item";
      const rank = document.createElement("span");
      rank.className = "mistake-rank";
      rank.textContent = String(index + 1).padStart(2, "0");
      const text = document.createElement("span");
      text.textContent = question.question;
      const total = document.createElement("span");
      total.className = "mistake-count";
      total.textContent = `${count} səhv`;
      item.append(rank, text, total);
      return item;
    }));
    elements.emptyMistakes.hidden = rankedMistakes.length > 0;
    elements.mistakesList.hidden = rankedMistakes.length === 0;
  }

  function renderAllQuestions() {
    questionsRendered = true;
    const searchTerm = elements.questionSearch.value.trim().toLocaleLowerCase("az");
    const selectedSubject = elements.questionSubjectFilter.value;
    const matchesFilter = (question, searchableText) =>
      (selectedSubject === "all" || question.subject === selectedSubject) &&
      (!searchTerm || searchableText.toLocaleLowerCase("az").includes(searchTerm));
    const filteredQuestions = allQuestions.filter((question) =>
      matchesFilter(question, [question.question, ...question.options, question.note || ""].join(" "))
    );
    const filteredTheory = theoryQuestions.filter((question) =>
      matchesFilter(question, `${question.question} ${question.answer}`)
    );
    const questionCards = filteredQuestions.map((question) => {
      const card = document.createElement("article");
      card.className = "question-entry";
      const subject = document.createElement("span");
      subject.className = "question-subject";
      subject.textContent = [SUBJECT_NAMES[question.subject] || "Digər", question.source]
        .filter(Boolean)
        .join(" · ");
      const title = document.createElement("h3");
      title.textContent = question.question;
      const correctAnswer = question.options[question.correctIndex];
      const answer = document.createElement("p");
      answer.className = "question-correct-answer";
      answer.textContent = correctAnswer;
      answer.setAttribute("aria-label", `Düzgün cavab: ${correctAnswer}`);
      card.append(subject, title, answer);
      if (question.note) {
        const note = document.createElement("p");
        note.className = "question-note";
        note.textContent = `Qeyd: ${question.note}`;
        card.append(note);
      }
      return card;
    });
    const theoryHeading = document.createElement("h3");
    theoryHeading.className = "question-list-heading";
    theoryHeading.textContent = "Nəzəri sualların qısa cavabları";
    const theoryCards = filteredTheory.map((question) => {
      const card = document.createElement("article");
      card.className = "question-entry";
      const source = document.createElement("span");
      source.className = "question-subject";
      source.textContent = [SUBJECT_NAMES[question.subject] || "Digər", question.source]
        .filter(Boolean)
        .join(" · ");
      const title = document.createElement("h3");
      title.textContent = question.question;
      const answer = document.createElement("p");
      answer.className = "theory-answer";
      answer.textContent = question.answer;
      card.append(source, title, answer);
      return card;
    });
    elements.questionsList.replaceChildren(
      ...questionCards,
      ...(theoryCards.length ? [theoryHeading, ...theoryCards] : [])
    );
    if (questionCards.length === 0 && theoryCards.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-mistakes";
      empty.textContent = searchTerm
        ? "Axtarışa uyğun sual tapılmadı."
        : "Bu mövzuda sual yoxdur.";
      elements.questionsList.replaceChildren(empty);
    }
    const total = filteredQuestions.length + filteredTheory.length;
    elements.questionsResults.textContent = `${total} nəticə`;
  }

  function scheduleQuestionRender() {
    window.clearTimeout(questionsRenderTimeout);
    questionsRenderTimeout = window.setTimeout(renderAllQuestions, 120);
  }

  function isMobileDevice() {
    return window.matchMedia("(max-width: 700px)").matches ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  }

  function isInstalled() {
    return navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  }

  function showInstallPrompt(message) {
    if (!isMobileDevice() || isInstalled()) return;
    if (installPromptShown) {
      if (deferredInstallPrompt && elements.installDialog.open) {
        elements.installMessage.textContent = message;
        elements.installAccept.hidden = false;
        elements.installDismiss.textContent = "Sonra";
      }
      return;
    }
    try {
      if (sessionStorage.getItem(INSTALL_PROMPT_KEY)) return;
      sessionStorage.setItem(INSTALL_PROMPT_KEY, "true");
    } catch (error) {
      // Session storage is optional; show the prompt for this page view.
    }
    installPromptShown = true;
    elements.installMessage.textContent = message;
    elements.installAccept.hidden = !deferredInstallPrompt;
    elements.installDismiss.textContent = deferredInstallPrompt ? "Sonra" : "Bağla";
    elements.installDialog.showModal();
  }

  function applyTheme(theme) {
    if (theme === "light") {
      document.documentElement.dataset.theme = "light";
      elements.themeToggle.setAttribute("aria-label", "Tünd rejimə keç");
      document.querySelector('meta[name="theme-color"]').content = "#f5f7f2";
    } else {
      delete document.documentElement.dataset.theme;
      elements.themeToggle.setAttribute("aria-label", "Açıq rejimə keç");
      document.querySelector('meta[name="theme-color"]').content = "#101412";
    }
  }

  function resetStats() {
    const subjectsToReset = currentSubject ? [currentSubject] : SUBJECT_IDS;
    if (subjectsToReset.every((subject) => state.subjects[subject].attempts === 0)) {
      showToast("Sıfırlanacaq statistika yoxdur.");
      return;
    }
    const confirmation = currentSubject
      ? `${SUBJECT_NAMES[currentSubject]} üzrə statistika sıfırlansın?`
      : "Bütün mövzuların statistikası sıfırlansın?";
    if (!window.confirm(confirmation)) return;
    window.clearInterval(timerId);
    for (const subject of subjectsToReset) state.subjects[subject] = makeSubjectStats();
    const questionsToReset = currentSubject
      ? questions
      : allQuestions;
    for (const question of questionsToReset) state.weights[question.id] = 1;
    previousQuestionId = null;
    updateStats();
    saveState();
    if (currentSubject) startQuestion();
    showToast("Statistika sıfırlandı.");
  }

  elements.nextButton.addEventListener("click", startQuestion);
  elements.resetButton.addEventListener("click", resetStats);
  elements.categoryButtons.forEach((button) => {
    button.addEventListener("click", () => chooseSubject(button.dataset.subject));
  });
  elements.categoryBack.addEventListener("click", showCategories);
  elements.statsToggle.addEventListener("click", () => {
    updateStats();
    elements.statsDialog.showModal();
  });
  elements.statsClose.addEventListener("click", () => elements.statsDialog.close());
  elements.statsDialog.addEventListener("click", (event) => {
    if (event.target === elements.statsDialog) elements.statsDialog.close();
  });
  elements.questionsToggle.addEventListener("click", () => {
    if (!questionsRendered) renderAllQuestions();
    elements.questionsDialog.showModal();
  });
  elements.questionsClose.addEventListener("click", () => elements.questionsDialog.close());
  elements.questionSearch.addEventListener("input", scheduleQuestionRender);
  elements.questionSubjectFilter.addEventListener("change", renderAllQuestions);
  elements.installDismiss.addEventListener("click", () => elements.installDialog.close());
  elements.installAccept.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    try {
      const prompt = deferredInstallPrompt;
      deferredInstallPrompt = null;
      await prompt.prompt();
      const choice = await prompt.userChoice;
      elements.installDialog.close();
      if (choice.outcome === "accepted") showToast("Tətbiq ana ekrana əlavə edildi.");
    } catch (error) {
      showToast("Quraşdırma pəncərəsini açmaq mümkün olmadı.");
    }
  });
  elements.themeToggle.addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      showToast("Görünüş seçimi yadda saxlanmadı.");
    }
  });
  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    applyTheme(savedTheme === "light" ? "light" : "dark");
  } catch (error) {
    applyTheme("dark");
    showStorageError("Görünüş seçimini oxumaq mümkün olmadı.");
  }

  updateStats();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    showInstallPrompt("Tətbiqi ana ekrandan aç və internetsiz də istifadə et.");
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (elements.installDialog.open) elements.installDialog.close();
  });
  window.addEventListener("load", () => {
    if (isInstalled() || !isMobileDevice()) return;
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const message = isIOS
      ? "Safari-də Paylaş düyməsinə toxun, sonra “Əsas ekrana əlavə et” seç."
      : "Brauzerin menyusundan “Əsas ekrana əlavə et” və ya “Tətbiqi quraşdır” seç.";
    showInstallPrompt(message);
  });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        showToast("Oflayn rejim aktivləşmədi. Tətbiqi onlayn istifadə edə bilərsən.");
      });
    });
  }
})();
