/**
 * V2V Next-Gen Digital Twin Environment
 * Single File Implementation
 */

// ==========================================
// 1. GLOBAL SETTINGS & CONFIG
// ==========================================
const Config = {
    simSpeed: 1,
    dayNight: 'day', // 'day' or 'night'
    fogDensity: 0, // 0 to 100
    trafficDensity: 5,
    states: {
        NORMAL: "normal",
        RISK_DETECTED: "risk_detected",
        REQUESTING_HELP: "requesting_help",
        BROKEN: "broken",
        RESPONDER: "responder",
        HELPING: "helping",
        RESET: "reset"
    },
    types: {
        NORMAL: "normal",
        MECHANIC: "mechanic",
        MEDICAL: "medical"
    },
    terrainZones: [
        { start: 0.2, end: 0.3, type: "blind_curve", rSpeedDrop: 0.4, color: "rgba(255, 165, 0, 0.2)" },
        { start: 0.5, end: 0.6, type: "landslide", rSpeedDrop: 0.3, color: "rgba(255, 0, 0, 0.2)" },
        { start: 0.75, end: 0.85, type: "low_visibility", rSpeedDrop: 0.5, color: "rgba(150, 150, 150, 0.4)" }
    ]
};

// ==========================================
// 1.5 AUDIO SETUP
// ==========================================
const sounds = {
    requesting: new Audio("https://assets.mixkit.co/sfx/preview/mixkit-alert-alarm-1005.mp3"), // Emergency alert
    arrived: new Audio("https://assets.mixkit.co/sfx/preview/mixkit-positive-interface-beep-221.mp3"), // Good vibe beep
    completed: new Audio("https://assets.mixkit.co/sfx/preview/mixkit-achievement-bell-600.mp3") // Thankful success bell
};
Object.values(sounds).forEach(s => s.volume = 0.5);

function playSound(type) {
    if (sounds[type]) {
        sounds[type].currentTime = 0;
        sounds[type].play().catch(err => console.log("Audio exception:", err));
    }
}

// ==========================================
// 2. CANVAS SETUP
// ==========================================
const roadCanvas = document.getElementById("roadCanvas");
const ctx = roadCanvas.getContext("2d");

const radarCanvas = document.getElementById("radarCanvas");
const rctx = radarCanvas.getContext("2d");

function resizeCanvases() {
    roadCanvas.width = document.getElementById("simArea").clientWidth;
    roadCanvas.height = document.getElementById("simArea").clientHeight;
    
    let radarRect = document.getElementById("radarCanvas").parentElement.getBoundingClientRect();
    radarCanvas.width = radarRect.width - 30; // padding offset
    radarCanvas.height = 200;
}
window.addEventListener('resize', resizeCanvases);
resizeCanvases();

// ==========================================
// 3. UTILITIES & MATH
// ==========================================
function randomId() {
    const states = ["DL", "HR", "PB", "MH", "KA"];
    return states[Math.floor(Math.random() * states.length)] + " " + Math.floor(1000 + Math.random() * 8999);
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function dist(p1, p2) {
    return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

// Parametric Mountain Road
function getPathPoint(t) {
    const w = roadCanvas.width;
    const h = roadCanvas.height;
    // Stretch t out to allow looping without teleport if possible, but here 0 to 1 sweeps left to right
    let x = w * t;
    let y = h / 2 + Math.sin(t * Math.PI * 3) * (h * 0.3) + Math.sin(t * Math.PI * 6) * (h * 0.1);
    return { x, y };
}

function getPathAngle(t) {
    let p1 = getPathPoint(t);
    let p2 = getPathPoint(t + 0.001);
    return Math.atan2(p2.y - p1.y, p2.x - p1.x);
}

// ==========================================
// 4. UI CONTROLLER (Analytics & Narration)
// ==========================================
class UIController {
    static init() {
        // Inputs
        document.getElementById("dayNightToggle").addEventListener("change", (e) => {
            Config.dayNight = e.target.checked ? 'night' : 'day';
            UIController.log(`Environment globally shifted to ${Config.dayNight.toUpperCase()} mode.`);
        });
        
        document.getElementById("fogSlider").addEventListener("input", (e) => {
            Config.fogDensity = parseInt(e.target.value);
            document.getElementById("fogVal").innerText = Config.fogDensity;
        });
        
        document.getElementById("trafficSlider").addEventListener("input", (e) => {
            Config.trafficDensity = parseInt(e.target.value);
            document.getElementById("trafficVal").innerText = Config.trafficDensity;
            VehicleManager.adjustTraffic();
        });
    }

    static updateAnalytics(stats) {
        document.getElementById('avgResponse').innerText = stats.avgResponse.toFixed(1);
        document.getElementById('activeEmg').innerText = stats.activeEmergencies;
        document.getElementById('successRate').innerText = stats.successRate;
    }

    static log(msg, type = 'log-success') {
        const logList = document.getElementById("logList");
        const div = document.createElement("div");
        div.className = type;
        const time = new Date().toLocaleTimeString();
        div.innerText = `[${time}] ${msg}`;
        logList.appendChild(div);
        logList.scrollTop = logList.scrollHeight;
    }

    static narrate(msg) {
        const overlay = document.getElementById("narrationOverlay");
        const text = overlay.querySelector(".narrationText");
        
        text.innerText = msg;
        overlay.classList.remove("hidden");
        overlay.style.opacity = 1;

        if (this.narrationTimeout) clearTimeout(this.narrationTimeout);
        this.narrationTimeout = setTimeout(() => {
            overlay.style.opacity = 0;
            setTimeout(() => overlay.classList.add("hidden"), 300);
        }, 4000);
    }
}

// Timeline Management
class Timeline {
    static reset() {
        document.getElementById("timelineProgress").innerHTML = `<div class="timeline-empty">Monitoring...</div>`;
    }
    static addStep(text, active=true) {
        const container = document.getElementById("timelineProgress");
        if(container.querySelector(".timeline-empty")) container.innerHTML = "";
        
        // Mark others done
        container.querySelectorAll(".timeline-item").forEach(item => {
            item.classList.remove("active");
            item.classList.add("done");
        });

        container.innerHTML += `
            <div class="timeline-item ${active ? 'active' : ''}">
                <div class="timeline-dot"></div>
                <span>${text}</span>
            </div>
        `;
    }
}

// ==========================================
// 5. COMMUNICATION SYSTEM (Decentralized)
// ==========================================
class CommunicationSystem {
    constructor() {
        this.packets = []; // Visual ripples
    }

    broadcast(senderVehicle, type, rangeLimit=300) {
        this.packets.push({
            x: senderVehicle.pos.x,
            y: senderVehicle.pos.y,
            radius: 0,
            maxRadius: rangeLimit,
            type: type,
            alpha: 1,
            color: type === 'EMERGENCY' ? '255, 51, 51' : '0, 240, 255'
        });
        
        UIController.log(`Broadcast: ${type} sent by ${senderVehicle.id} (Range: ${rangeLimit}m)`);
        UIController.narrate(`“Broadcasting ${type} signal...”`);

        // Receiver Logic
        return new Promise((resolve) => {
            setTimeout(() => {
                let responses = [];
                VehicleManager.vehicles.forEach(v => {
                    if (v === senderVehicle || v.state === Config.states.BROKEN) return;
                    let d = dist(v.pos, senderVehicle.pos);
                    if (d <= rangeLimit) {
                        responses.push(v);
                    }
                });
                resolve(responses);
            }, 1000 / Config.simSpeed); // Simulated network delay
        });
    }

    updateAndDraw(ctx) {
        for (let i = this.packets.length - 1; i >= 0; i--) {
            let p = this.packets[i];
            p.radius += 3 * Config.simSpeed;
            p.alpha = 1 - (p.radius / p.maxRadius);

            if (p.radius >= p.maxRadius || p.alpha <= 0) {
                this.packets.splice(i, 1);
                continue;
            }

            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${p.color}, ${Math.max(0, p.alpha)})`;
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    }
}
const Comms = new CommunicationSystem();

// ==========================================
// 6. EMERGENCY MANAGER
// ==========================================
class EmergencyManager {
    constructor() {
        this.activeEmgs = [];
        this.totalEmgs = 0;
        this.resolvedEmgs = 0;
        this.startTime = Date.now();
    }

    async triggerEmergency(vehicle, emgType, driverCondition, simulateNoHelp = false) {
        if (vehicle.state === Config.states.BROKEN) return;

        this.totalEmgs++;
        let startTime = Date.now();
        vehicle.state = Config.states.BROKEN;
        vehicle.targetSpeed = 0; // Stop
        vehicle.speed = 0;
        
        Timeline.addStep("Request Sent: " + emgType.toUpperCase());
        UIController.narrate(`“Emergency DETECTED on ${vehicle.id}. Driver: ${driverCondition}”`);
        UIController.log(`Sys Warning: ${vehicle.id} broke down (${emgType})`, 'log-error');
        playSound('requesting');
        
        // Push the broken vehicle to the side so others can pass
        vehicle.laneOffset = -20;

        // Allow some time for visual stop
        await new Promise(r => setTimeout(r, 1000 / Config.simSpeed));

        Timeline.addStep("Broadcasting...");
        
        let range = simulateNoHelp ? 50 : 300; // Small range to simulate failure
        let responders = await Comms.broadcast(vehicle, 'EMERGENCY', range);

        Timeline.addStep("Vehicles Evaluating...");
        UIController.narrate(`“Evaluating optimal responders...”`);
        
        if (simulateNoHelp || responders.length === 0) {
            UIController.log(`No direct responders found. Multi-hop required!`, 'log-warn');
            UIController.narrate(`“Direct signal failed! Initiating Multi-Hop...”`);
            // Simulating Multi-hop Delay
            await new Promise(r => setTimeout(r, 1500 / Config.simSpeed));
            let newResponders = await Comms.broadcast(vehicle, 'MULTI_HOP_SOS', 800);
            responders = newResponders;
        }

        if (responders.length === 0) {
            Timeline.addStep("Satellite Fallback...", false);
            UIController.narrate(`“V2V Mesh Failed. Attempting satellite fallback.”`);
            setTimeout(() => {
                UIController.log(`Satellite ping failed. Target isolated.`, 'log-error');
                Timeline.addStep("Rescue Failed!");
            }, 2000);
            return;
        }

        // Scoring responders
        let bestScore = -Infinity;
        let bestResponder = null;

        responders.forEach(r => {
            let d = dist(r.pos, vehicle.pos);
            let score = 1000 - d; // Closer is better
            if (emgType === 'medical' && r.type === Config.types.MEDICAL) score += 2000;
            if (emgType === 'breakdown' && r.type === Config.types.MECHANIC) score += 2000;
            
            if (score > bestScore) {
                bestScore = score;
                bestResponder = r;
            }
        });

        Timeline.addStep("Responder Selected");
        bestResponder.state = Config.states.RESPONDER;
        bestResponder.targetEntity = vehicle;
        
        UIController.log(`Dispatcher: Assigned ${bestResponder.id} to ${vehicle.id}`);
        UIController.narrate(`“Dispatching ${bestResponder.type.toUpperCase()} assistance...”`);

        // Cooperative Traffic: slow down nearby vehicles to make a corridor
        this.createCorridor(vehicle);

        this.monitorArrival(bestResponder, vehicle, startTime);
    }

    createCorridor(targetVeh) {
        VehicleManager.vehicles.forEach(v => {
            if (v.state === Config.states.NORMAL && dist(v.pos, targetVeh.pos) < 200) {
                v.targetSpeed = v.baseSpeed * 0.3; // slow down
                v.laneOffset = 15; // Shift slightly (create corridor)
            }
        });
    }

    monitorArrival(responder, broken, startTime) {
        let check = setInterval(() => {
            if(dist(responder.pos, broken.pos) < 30) {
                clearInterval(check);
                responder.speed = 0; // stop
                responder.targetSpeed = 0;
                responder.state = Config.states.HELPING;
                
                Timeline.addStep("Arrived & Assisting");
                UIController.narrate(`“Help has arrived. Commencing assistance.”`);
                UIController.log(`Assistance in progress for ${broken.id}`);
                playSound('arrived');
                
                // Responder parks behind broken vehicle
                responder.laneOffset = -20;

                setTimeout(() => {
                    this.resolveEmergency(responder, broken, startTime);
                }, 15000 / Config.simSpeed);
            }
        }, 100);
    }

    resolveEmergency(responder, broken, startTime) {
        broken.state = Config.states.NORMAL;
        broken.speed = broken.baseSpeed;
        
        responder.state = Config.states.NORMAL;
        responder.targetEntity = null;
        
        // Reset corridor
        VehicleManager.vehicles.forEach(v => {
            if (v.laneOffset !== 0) v.laneOffset = 0;
        });

        this.resolvedEmgs++;
        UIController.narrate(`“Incident fully resolved. Traffic restored.”`);
        Timeline.addStep("Resolved");
        playSound('completed');
        setTimeout(() => Timeline.reset(), 3000);

        let duration = (Date.now() - startTime) / 1000; // in sec
        UIController.updateAnalytics({
            avgResponse: duration,
            activeEmergencies: 0,
            successRate: Math.round((this.resolvedEmgs / this.totalEmgs) * 100)
        });
    }
}
const EmgManager = new EmergencyManager();

// ==========================================
// 7. VEHICLE & MANAGER LOGIC
// ==========================================
class Vehicle {
    constructor() {
        this.id = randomId();
        this.t = Math.random(); 
        
        // Random assign roles
        let r = Math.random();
        this.type = r > 0.8 ? Config.types.MECHANIC : (r > 0.6 ? Config.types.MEDICAL : Config.types.NORMAL);
        
        this.baseSpeed = 0.0004 + (Math.random() * 0.0002);
        this.speed = this.baseSpeed;
        this.targetSpeed = this.baseSpeed;
        
        this.fuel = 100;
        this.state = Config.states.NORMAL;
        
        this.pos = getPathPoint(this.t);
        this.angle = getPathAngle(this.t);
        this.laneOffset = 0; 
        
        // Predictive analytics flag
        this.prevSpeeds = [this.speed];
    }

    update() {
        if (this.state === Config.states.BROKEN || this.state === Config.states.HELPING) {
            this.speed = 0;
            return;
        }

        // --- Terrain Risk Check ---
        let inZone = false;
        let targetZoneDrop = 1;
        Config.terrainZones.forEach(z => {
            if (this.t >= z.start && this.t <= z.end) {
                targetZoneDrop = z.rSpeedDrop;
                inZone = true;
            }
        });

        if (this.state === Config.states.NORMAL) {
            this.targetSpeed = this.baseSpeed * targetZoneDrop;
        }

        if (this.state === Config.states.RESPONDER && this.targetEntity) {
            this.targetSpeed = this.baseSpeed * 1.5; // Responders go faster
        }

        // Collision Avoidance / Distance keeping
        let vehicleAhead = this.getVehicleAhead();
        if (vehicleAhead) {
            let distToAhead = this.tDist(vehicleAhead.t, this.t);
            if (distToAhead < 0.03 && vehicleAhead.speed < this.speed) {
                this.targetSpeed = vehicleAhead.speed; // Match speed
            }
        }

        // Predictive Issue Detection
        this.prevSpeeds.push(this.speed);
        if(this.prevSpeeds.length > 30) this.prevSpeeds.shift();
        
        if (this.state === Config.states.NORMAL) {
            let drop = this.prevSpeeds[0] - this.speed;
            if (drop > 0.0002 && !inZone && this.speed > 0) {
               // this.state = Config.states.RISK_DETECTED; // Disable continuous triggers to avoid spam
            }
        }

        // Smooth acceleration/deceleration
        this.speed = lerp(this.speed, this.targetSpeed, 0.05 * Config.simSpeed);
        
        // Move
        this.t += this.speed * Config.simSpeed;
        if (this.t > 1) {
            this.t = 0; // Loop around
            this.fuel = 100; // refuel on loop
        }
        
        this.pos = getPathPoint(this.t);
        
        // Apply lane offset
        if(this.laneOffset !== 0) {
            let a = getPathAngle(this.t) + Math.PI/2;
            this.pos.x += Math.cos(a) * this.laneOffset;
            this.pos.y += Math.sin(a) * this.laneOffset;
        }

        this.angle = getPathAngle(this.t);
    }

    tDist(tAhead, tBehind) {
        if (tAhead > tBehind) return tAhead - tBehind;
        return (1 - tBehind) + tAhead; // Wrap around
    }

    getVehicleAhead() {
        let ahead = null;
        let minDist = 1;
        VehicleManager.vehicles.forEach(v => {
            if (v === this) return;
            if (Math.abs(this.laneOffset - v.laneOffset) > 10) return; // Allow passing without collision
            let d = this.tDist(v.t, this.t);
            if (d > 0 && d < minDist) {
                minDist = d;
                ahead = v;
            }
        });
        return ahead;
    }

    getColor() {
        if (this.state === Config.states.BROKEN) return "#ff3333";
        if (this.state === Config.states.RESPONDER) return "#00ff00";
        if (this.state === Config.states.HELPING) return "#00aaee";
        // Type colors
        if (this.type === Config.types.MECHANIC) return "#ffaa00"; // Orange
        if (this.type === Config.types.MEDICAL) return "#ff99e6"; // Pink
        return "#ffffff";
    }

    draw(ctx) {
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y);
        ctx.rotate(this.angle);

        // Blinking logic for broken/responder
        let blink = false;
        if ((this.state === Config.states.BROKEN || this.state === Config.states.RESPONDER) && Math.floor(Date.now() / 200) % 2 === 0) {
            blink = true;
        }

        // Glow
        if (blink) {
            ctx.shadowBlur = 20;
            ctx.shadowColor = this.getColor();
        }

        // Draw Car Body
        ctx.fillStyle = this.getColor();
        ctx.fillRect(-8, -5, 16, 10);
        
        // Headlights at Night
        if (Config.dayNight === 'night') {
            ctx.beginPath();
            ctx.moveTo(8, -4);
            ctx.lineTo(80, -25);
            ctx.lineTo(80, 25);
            ctx.lineTo(8, 4);
            let grad = ctx.createLinearGradient(8, 0, 80, 0);
            grad.addColorStop(0, 'rgba(255, 255, 200, 0.6)');
            grad.addColorStop(1, 'rgba(255, 255, 200, 0)');
            ctx.fillStyle = grad;
            ctx.shadowBlur = 0; // Turn off body shadow for headlight
            ctx.fill();
        }

        ctx.restore();

        // Draw Plate / Label
        ctx.fillStyle = this.getColor();
        ctx.font = "10px sans-serif";
        ctx.fillText(this.id, this.pos.x - 15, this.pos.y - 15);
    }
}

class SystemVehicleManager {
    constructor() {
        this.vehicles = [];
    }

    adjustTraffic() {
        let diff = Config.trafficDensity - this.vehicles.length;
        if (diff > 0) {
            for (let i = 0; i < diff; i++) this.vehicles.push(new Vehicle());
        } else if (diff < 0) {
            // Remove random normal vehicles
            let nV = this.vehicles.filter(v => v.state === Config.states.NORMAL);
            for(let i=0; i<Math.abs(diff) && nV.length > 0; i++) {
                let toKill = nV.pop();
                this.vehicles = this.vehicles.filter(v => v !== toKill);
            }
        }
    }

    updateAndDraw(ctx) {
        this.vehicles.forEach(v => v.update());
        // Sort by Y for slight depth
        this.vehicles.sort((a,b) => a.pos.y - b.pos.y).forEach(v => v.draw(ctx));
    }
}
const VehicleManager = new SystemVehicleManager();

// ==========================================
// 8. RADAR SYSTEM
// ==========================================
class Radar {
    constructor() {
        this.sweepAngle = 0;
    }
    updateAndDraw(ctx, canvas) {
        let w = canvas.width;
        let h = canvas.height;
        let cx = w/2;
        let cy = h/2;

        ctx.fillStyle = "rgba(2, 5, 10, 0.1)"; // fade effect for trail
        ctx.fillRect(0, 0, w, h);

        // Draw Grid
        ctx.strokeStyle = "rgba(0, 240, 255, 0.2)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for(let i=0; i<h; i+=40) { ctx.moveTo(0, i); ctx.lineTo(w, i); }
        for(let i=0; i<w; i+=40) { ctx.moveTo(i, 0); ctx.lineTo(i, h); }
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, 80, 0, Math.PI*2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, 40, 0, Math.PI*2);
        ctx.stroke();

        // Draw Sweep
        this.sweepAngle += 0.05 * Config.simSpeed;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(this.sweepAngle);
        
        ctx.beginPath();
        ctx.moveTo(0,0);
        ctx.lineTo(w,0);
        ctx.strokeStyle = "#00f0ff";
        ctx.stroke();
        
        let grad = ctx.createLinearGradient(0,0,0,50);
        ctx.beginPath();
        ctx.moveTo(0,0);
        ctx.arc(0,0, 150, 0, -0.6, true);
        ctx.fillStyle = "rgba(0, 240, 255, 0.4)";
        ctx.fill();
        ctx.restore();

        // Draw Blips (scaled down positions)
        VehicleManager.vehicles.forEach(v => {
            let rx = (v.pos.x / roadCanvas.width) * w;
            let ry = (v.pos.y / roadCanvas.height) * h;
            
            // Clamp
            rx = Math.max(5, Math.min(w-5, rx));
            ry = Math.max(5, Math.min(h-5, ry));

            ctx.beginPath();
            ctx.arc(rx, ry, 3, 0, Math.PI*2);
            ctx.fillStyle = v.getColor();
            ctx.shadowBlur = 5;
            ctx.shadowColor = ctx.fillStyle;
            ctx.fill();
            ctx.shadowBlur = 0; // reset
        });

    }
}
const RadarSys = new Radar();

// ==========================================
// 9. DRAW ENVIRONMENT & PATH
// ==========================================
function drawEnvironment(ctx) {
    ctx.clearRect(0,0, roadCanvas.width, roadCanvas.height);

    if(Config.dayNight === 'night') {
        ctx.fillStyle = "rgba(0, 0, 5, 0.9)";
        ctx.fillRect(0,0, roadCanvas.width, roadCanvas.height);
    }

    // Draw Terrain Zones
    Config.terrainZones.forEach(z => {
        ctx.beginPath();
        for(let t = z.start; t <= z.end; t += 0.01) {
            let p = getPathPoint(t);
            if(t === z.start) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = z.color;
        ctx.lineWidth = 120; // Wide zone area
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.stroke();
    });

    // Draw Road Base
    ctx.beginPath();
    for(let t=0; t<=1; t+= 0.005) {
        let p = getPathPoint(t);
        if(t===0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = "#333";
    ctx.lineWidth = 40;
    ctx.lineJoin = "round";
    ctx.stroke();

    // Draw Lane Markings
    ctx.beginPath();
    for(let t=0; t<=1; t+= 0.01) {
        let p = getPathPoint(t);
        if(t===0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([15, 15]);
    ctx.stroke();
    ctx.setLineDash([]); // Reset dash

    // Draw Fog Overlay
    if (Config.fogDensity > 0) {
        let intensity = Config.fogDensity / 100;
        ctx.fillStyle = `rgba(180, 190, 200, ${intensity * 0.7})`;
        ctx.fillRect(0,0, roadCanvas.width, roadCanvas.height);
        
        // Simulating scrolling fog patches
        let t = Date.now() / 2000;
        for(let i = 0; i<3; i++) {
            let cx = (Math.sin(t + i) * roadCanvas.width/2) + roadCanvas.width/2;
            let cy = (Math.cos(t*1.5 + i) * roadCanvas.height/2) + roadCanvas.height/2;
            let rad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 300);
            rad.addColorStop(0, `rgba(220, 220, 220, ${intensity * 0.4})`);
            rad.addColorStop(1, 'rgba(220, 220, 220, 0)');
            ctx.fillStyle = rad;
            ctx.fillRect(0,0, roadCanvas.width, roadCanvas.height);
        }
    }
}

// ==========================================
// 10. MAIN LOOP
// ==========================================
function engineLoop() {
    drawEnvironment(ctx);
    
    Comms.updateAndDraw(ctx);
    VehicleManager.updateAndDraw(ctx);
    
    RadarSys.updateAndDraw(rctx, radarCanvas);
    
    requestAnimationFrame(engineLoop);
}

// ==========================================
// 11. USER INTERACTION & DEMO HOOKS
// ==========================================
roadCanvas.addEventListener("click", (e) => {
    // Find closest vehicle
    let rect = roadCanvas.getBoundingClientRect();
    let cx = e.clientX - rect.left;
    let cy = e.clientY - rect.top;

    let closest = null;
    let minD = Infinity;

    VehicleManager.vehicles.forEach(v => {
        let d = dist({x: cx, y: cy}, v.pos);
        if (d < 30 && d < minD) {
            minD = d;
            closest = v;
        }
    });

    if (closest) {
        window.openEmergencyPopup(closest);
    }
});

let selectedVehicle = null;

window.openEmergencyPopup = function(vehicle) {
    selectedVehicle = vehicle;
    document.getElementById("targetPlate").innerText = vehicle.id;
    document.getElementById("emergencyPopup").classList.remove("hidden");
};

window.closeEmergencyPopup = function() {
    document.getElementById("emergencyPopup").classList.add("hidden");
    selectedVehicle = null;
};

window.confirmEmergency = function(type, subtype) {
    if(!selectedVehicle) return;
    let driverCond = document.getElementById("driverCondition").value;
    EmgManager.triggerEmergency(selectedVehicle, type, driverCond);
    window.closeEmergencyPopup();
};

window.triggerDemo = function(scenario) {
    let normals = VehicleManager.vehicles.filter(v => v.state === Config.states.NORMAL);
    if(normals.length === 0) return alert("Wait for traffic to normalize!");
    let target = normals[Math.floor(Math.random() * normals.length)];

    if (scenario === 'breakdown') {
        EmgManager.triggerEmergency(target, 'breakdown', 'conscious');
    } else if (scenario === 'medical') {
        EmgManager.triggerEmergency(target, 'medical', 'critical');
    } else if (scenario === 'no_help') {
        EmgManager.triggerEmergency(target, 'breakdown', 'injured', true);
    }
};

window.setSpeed = function(val) {
    Config.simSpeed = val;
    document.querySelectorAll(".speed-btn").forEach(btn => {
        btn.classList.remove("active");
        if(btn.innerText.includes(val)) btn.classList.add("active");
    });
};

// ==========================================
// INITIALIZATION
// ==========================================
window.onload = () => {
    UIController.init();
    VehicleManager.adjustTraffic();
    Timeline.reset();
    engineLoop();
    UIController.log("System Initialization Complete. V2V Mesh Active.");
    UIController.narrate("“V2V Mesh Network Online. Monitoring Traffic...”");

    let action = localStorage.getItem("v2v_action");

    if (action === "helpCompleted") {
        localStorage.removeItem("v2v_action");

        // ⏳ IMPORTANT DELAY
        setTimeout(() => {
            triggerAutoHelp();
        }, 1500); // 1.5 sec delay so UI loads properly
    }
};

function triggerAutoHelp() {
    UIController.log("V2V Sync: Assistance connection established");
    UIController.narrate("“Driver connected. Assistance in progress.”");

    // Timeline should reflect continuation (not restart)
    Timeline.reset();
    Timeline.addStep("Connection Established");
    Timeline.addStep("Arrived & Assisting");

    // Pick 2 vehicles
    let vehicles = VehicleManager.vehicles;
    if (vehicles.length < 2) return;

    let broken = vehicles[0];
    let responder = vehicles[1];

    // FORCE them to same location (so it looks real)
    responder.t = broken.t;

    // Set states
    broken.state = Config.states.BROKEN;
    broken.speed = 0;
    broken.targetSpeed = 0;
    broken.laneOffset = -20;

    responder.state = Config.states.HELPING;
    responder.speed = 0;
    responder.targetSpeed = 0;
    responder.laneOffset = -20;

    playSound('arrived');

    // Optional: resolve after some time
    setTimeout(() => {
        EmgManager.resolveEmergency(responder, broken, Date.now() - 5000);
    }, 8000);
};