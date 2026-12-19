
import {
    FilesetResolver,
    HandLandmarker
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const video = document.querySelector("#camera");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");

const startBtn = document.querySelector("#start");
const stopBtn = document.querySelector("#stop");
const placeholder = document.querySelector("#placeholder");

const status = document.querySelector("#status");
const tracking = document.querySelector("#tracking");
const volume = document.querySelector("#volume");

const keys = [...document.querySelectorAll(".keys button")];

const frequencies = [
    261.63, 293.66, 329.63, 349.23,
    392.00, 440.00, 493.88, 523.25
];

let stream = null;
let tracker = null;
let raf = 0;

let lastVideo = -1;
let lastNote = -1;
let lastTime = 0;

let audio = null;
let masterGain = null;
let audioUnlocked = false;


// ========================================
// АУДИО ДЛЯ IOS SAFARI
// ========================================

function createAudio() {
    if (audio) return;

    const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
        throw new Error("Web Audio API не поддерживается");
    }

    audio = new AudioContextClass();

    masterGain = audio.createGain();
    masterGain.gain.value = Number(volume.value) / 100 * 0.22;

    masterGain.connect(audio.destination);
}


async function unlockAudio() {
    createAudio();

    // Запрашиваем активацию аудиоконтекста.
    if (audio.state !== "running") {
        await audio.resume();
    }

    // Дополнительная разблокировка для iOS Safari.
    if (!audioUnlocked) {
        const oscillator = audio.createOscillator();
        const silentGain = audio.createGain();

        oscillator.type = "sine";
        oscillator.frequency.value = 440;

        silentGain.gain.value = 0.00001;

        oscillator.connect(silentGain);
        silentGain.connect(audio.destination);

        const now = audio.currentTime;

        oscillator.start(now);
        oscillator.stop(now + 0.05);

        audioUnlocked = true;
    }

    if (audio.state !== "running") {
        await audio.resume();
    }

    return audio.state === "running";
}


// ========================================
// ГРОМКОСТЬ
// ========================================

volume.addEventListener("input", () => {
    if (masterGain) {
        masterGain.gain.value =
            Number(volume.value) / 100 * 0.22;
    }
});


// ========================================
// ВОСПРОИЗВЕДЕНИЕ НОТ
// ========================================

function play(index) {
    if (!audio || !masterGain) return;
    if (audio.state !== "running") return;

    const now = audio.currentTime;

    const oscillator = audio.createOscillator();
    const noteGain = audio.createGain();

    oscillator.type = "triangle";
    oscillator.frequency.value = frequencies[index];

    oscillator.connect(noteGain);
    noteGain.connect(masterGain);

    noteGain.gain.setValueAtTime(0.0001, now);
    noteGain.gain.exponentialRampToValueAtTime(0.5, now + 0.012);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    oscillator.start(now);
    oscillator.stop(now + 0.36);

    keys.forEach((key, i) => {
        key.classList.toggle("active", i === index);
    });

    setTimeout(() => {
        keys[index].classList.remove("active");
    }, 160);
}


// ========================================
// ЭКРАННЫЕ КЛАВИШИ
// ========================================

keys.forEach((key, index) => {
    key.addEventListener("pointerdown", async (event) => {
        event.preventDefault();

        try {
            const ready = await unlockAudio();

            if (ready) {
                play(index);
            }
        } catch (error) {
            console.error("Ошибка аудио:", error);
            status.textContent = "Ошибка звука: " + error.message;
        }
    });
});


// ========================================
// ЗАГРУЗКА МОДЕЛИ
// ========================================

async function makeTracker() {
    status.textContent = "Загружаем модель распознавания…";

    const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
    );

    return HandLandmarker.createFromOptions(vision, {
        baseOptions: {
            modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
            delegate: "GPU"
        },
        runningMode: "VIDEO",
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55
    });
}


// ========================================
// РАЗМЕР CANVAS
// ========================================

function resize() {
    const rect = video.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = rect.width * d;
    canvas.height = rect.height * d;

    ctx.setTransform(d, 0, 0, d, 0, 0);
}


// ========================================
// ОТРИСОВКА РУКИ
// ========================================

function draw(points) {
    const width = video.clientWidth;
    const height = video.clientHeight;

    const links = [
        [0,1],[1,2],[2,3],[3,4],
        [0,5],[5,6],[6,7],[7,8],
        [5,9],[9,10],[10,11],[11,12],
        [9,13],[13,14],[14,15],[15,16],
        [13,17],[17,18],[18,19],[19,20],
        [0,17]
    ];

    ctx.clearRect(0, 0, width, height);

    ctx.strokeStyle = "#72edb5";
    ctx.lineWidth = 3;

    for (const [a, b] of links) {
        ctx.beginPath();

        ctx.moveTo(
            points[a].x * width,
            points[a].y * height
        );

        ctx.lineTo(
            points[b].x * width,
            points[b].y * height
        );

        ctx.stroke();
    }

    for (const point of points) {
        ctx.beginPath();

        ctx.arc(
            point.x * width,
            point.y * height,
            3.5,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = "white";
        ctx.fill();
    }

    const finger = points[8];

    ctx.beginPath();
    ctx.arc(
        finger.x * width,
        finger.y * height,
        9,
        0,
        Math.PI * 2
    );

    ctx.fillStyle = "#ffcf5a";
    ctx.fill();
}


// ========================================
// ОБРАБОТКА ВИДЕО
// ========================================

function loop() {
    if (
        video.readyState >= 2 &&
        video.currentTime !== lastVideo
    ) {
        lastVideo = video.currentTime;

        const result = tracker.detectForVideo(
            video,
            performance.now()
        );

        ctx.clearRect(
            0,
            0,
            canvas.clientWidth,
            canvas.clientHeight
        );

        if (result.landmarks?.length) {
            const points = result.landmarks[0];

            draw(points);

            tracking.textContent = "Рука обнаружена";

            const x = 1 - points[8].x;

            if (points[8].y > 0.62) {
                const note = Math.min(
                    7,
                    Math.floor(x * 8)
                );

                const now = performance.now();

                if (
                    note !== lastNote ||
                    now - lastTime > 420
                ) {
                    play(note);

                    lastNote = note;
                    lastTime = now;
                }
            } else {
                lastNote = -1;
            }
        } else {
            tracking.textContent = "Покажи руку камере";
            lastNote = -1;
        }
    }

    raf = requestAnimationFrame(loop);
}


// ========================================
// ЗАПУСК
// ========================================

async function start() {
    startBtn.disabled = true;

    status.textContent = "Активируем звук…";

    try {
        // Важно: вызывается непосредственно после нажатия.
        const ready = await unlockAudio();

        if (!ready) {
            throw new Error("Не удалось запустить звук");
        }

        status.textContent = "Запрашиваем камеру…";

        stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
                facingMode: "user",
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30, max: 30 }
            }
        });

        video.srcObject = stream;

        await video.play();

        placeholder.classList.add("hidden");

        resize();

        window.addEventListener("resize", resize);

        tracker = await makeTracker();

        status.textContent =
            "Работаем — обработка на iPhone";

        stopBtn.disabled = false;

        raf = requestAnimationFrame(loop);

    } catch (error) {
        console.error(error);

        status.textContent = "Ошибка: " + error.message;

        startBtn.disabled = false;

        if (stream) {
            stream.getTracks().forEach(track => track.stop());
        }

        stream = null;
    }
}


// ========================================
// ОСТАНОВКА
// ========================================

function stop() {
    cancelAnimationFrame(raf);

    if (stream) {
        stream.getTracks().forEach(track => track.stop());
    }

    stream = null;
    video.srcObject = null;

    if (tracker) {
        tracker.close();
        tracker = null;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    placeholder.classList.remove("hidden");

    tracking.textContent = "Камера остановлена";
    status.textContent = "Остановлено";

    startBtn.disabled = false;
    stopBtn.disabled = true;

    lastNote = -1;
}


// ========================================
// СОБЫТИЯ
// ========================================

startBtn.addEventListener("click", start);
stopBtn.addEventListener("click", stop);


// ========================================
// SERVICE WORKER
// ========================================

if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker
            .register("./sw.js")
            .catch(console.warn);
    });
}
