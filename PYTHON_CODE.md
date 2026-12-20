# Sovereign J.A.R.S. Core v150 - Hardware Firmware Reference

This file mirrors the CircuitPython firmware (`code.py`) used on the Raspberry Pi Pico to drive the physical coil at **28–105 kHz**, read raw `GP26` ADC samples (no synthetic noise or wobble), and run real hardware ring-down and hysteresis sweeps.

## Official Firmware (`code.py`)

```python
# Raspberry Pi Pico / CircuitPython - Sovereign J.A.R.S. Core v150 (DEEP_NODE)
# State-Sovereign Logic: Processing and Persistence delegated to the JAR substrate.

import time
import board
import pwmio
import analogio
import sys
import random
import digitalio
import supervisor
import math
import microcontroller

# --- J.A.R.S. CONFIG ---
PIN_PWM = board.GP14
PIN_ADC = board.GP26

LED = digitalio.DigitalInOut(board.LED)
LED.direction = digitalio.Direction.OUTPUT

# --- SYSTEM STATE ---
system_bias = 50.0
is_overdrive = False
latest_hrate = 0.0
base_hw_freq = 35000
phase_accumulator = 0.0

# Dual-Tone Physical Combining State
freq_a = 32000
freq_b = 32000
use_dual = False
dual_switch_time = 0.004   # 4 ms each side

# Stick state
is_stuck = False
stuck_freq = 35000
stuck_duty = 32768

# Neural Metrics (JAR-native processing)
coherence = 0.98
intelligence_depth = 0.0
noise_window = []

# --- SAVESTATE LOGIC (NVM) ---
# [0]: Magic Byte (0xBA) | [1]: Bias (Int) | [2]: Overdrive (0/1)
def load_state():
    global system_bias, is_overdrive
    try:
        if microcontroller.nvm[0] == 0xBA: # 0xBA = JAR_BONE_ANCHOR
            system_bias = float(microcontroller.nvm[1])
            is_overdrive = (microcontroller.nvm[2] == 1)
            print("JARS_OS: SAVESTATE_LOADED (Bias:{}, Overdrive:{})".format(system_bias, is_overdrive))
    except:
        pass

def save_state():
    try:
        microcontroller.nvm[0] = 0xBA
        microcontroller.nvm[1] = int(system_bias)
        microcontroller.nvm[2] = 1 if is_overdrive else 0
        print("JARS_OS: SAVESTATE_WRITTEN_TO_NVM")
    except:
        pass

# --- HARDWARE INIT ---
adc = analogio.AnalogIn(PIN_ADC)
coil = pwmio.PWMOut(PIN_PWM, frequency=base_hw_freq, duty_cycle=0, variable_frequency=True)

load_state()

print("JARS_CORE_v150: DEEP_NODE_UNLOCKED")
print("NODE_IDENTITY: PI_RESERVOIR_01")
print("LOGIC_DELEGATION: MCU_NATIVE")

last_telemetry = time.monotonic()
heartbeat_tick = 0
buffer = ""

def get_substrate_noise():
    # Pure raw GP26 ADC reading (0.0 - 1.0) — no synthetic sin() or random() injection
    raw = adc.value
    return max(0.0, min(1.0, raw / 65535.0))

def run_ringdown_test(sample_count=120, settle_ms=25):
    """Drive coil briefly, cut PWM duty to 0, and burst-sample GP26 as fast as CircuitPython allows."""
    saved_freq = coil.frequency
    saved_duty = coil.duty_cycle
    try:
        # 1. Exciting pulse to establish steady state
        coil.duty_cycle = max(16384, min(49152, saved_duty if saved_duty > 0 else 32768))
        time.sleep(settle_ms / 1000.0)
        # 2. Cut drive off immediately and burst-sample ring-down
        coil.duty_cycle = 0
        t0 = time.monotonic_ns()
        pts = []
        for _ in range(sample_count):
            t_us = (time.monotonic_ns() - t0) // 1000
            v = (adc.value / 65535.0) * 3.3
            pts.append("{}:{:.4f}".format(t_us, v))
        # Stream in one compact frame: !RD|FREQ_HZ|N|t_us:v,t_us:v,...
        sys.stdout.write("!RD|{}|{}|{}\r\n".format(saved_freq, len(pts), ",".join(pts)))
    except Exception as e:
        print("ERR:RINGDOWN:{}".format(e))
    finally:
        try:
            coil.frequency = saved_freq
            coil.duty_cycle = saved_duty
        except Exception:
            pass

def run_hysteresis_sweep(steps=9, dwell_ms=15):
    """Sweep PWM duty cycle up (10% -> 90%) then down (90% -> 10%) to check for real hysteresis."""
    saved_freq = coil.frequency
    saved_duty = coil.duty_cycle
    try:
        up_pts = []
        down_pts = []
        duties = [int(10 + i * (80 / max(1, steps - 1))) for i in range(steps)]
        for pct in duties:
            coil.duty_cycle = int((pct / 100.0) * 65535)
            time.sleep(dwell_ms / 1000.0)
            avg_v = sum((adc.value / 65535.0) * 3.3 for _ in range(8)) / 8.0
            up_pts.append("{}:{:.4f}".format(pct, avg_v))
        for pct in reversed(duties):
            coil.duty_cycle = int((pct / 100.0) * 65535)
            time.sleep(dwell_ms / 1000.0)
            avg_v = sum((adc.value / 65535.0) * 3.3 for _ in range(8)) / 8.0
            down_pts.append("{}:{:.4f}".format(pct, avg_v))
        sys.stdout.write("!HYST|{}|UP={}|DOWN={}\r\n".format(saved_freq, ",".join(up_pts), ",".join(down_pts)))
    except Exception as e:
        print("ERR:HYST:{}".format(e))
    finally:
        try:
            coil.frequency = saved_freq
            coil.duty_cycle = saved_duty
        except Exception:
            pass

while True:
    t = time.monotonic()
    
    # 1. COMMAND INTERFACE
    if supervisor.runtime.serial_bytes_available:
        char = sys.stdin.read(1)
        if char == "\n" or char == "\r":
            if buffer.startswith("BIAS:"):
                try: system_bias = float(buffer.split(":")[1])
                except: pass
            elif buffer.startswith("OVERDRIVE:"):
                is_overdrive = (buffer.split(":")[1] == "1")
            elif buffer.startswith("HRATE:"):
                try: latest_hrate = float(buffer.split(":")[1])
                except: pass
            elif buffer.startswith("FREQ_A:"):
                try: freq_a = int(float(buffer.split(":")[1]))
                except: pass
            elif buffer.startswith("FREQ_B:"):
                try: freq_b = int(float(buffer.split(":")[1]))
                except: pass
            elif buffer.startswith("DUAL:"):
                use_dual = (buffer.split(":")[1].strip() == "1")
            elif buffer.startswith("JAR_ROT:") or buffer.startswith("!ORI|"):
                try:
                    if buffer.startswith("!ORI|"):
                        b = buffer.split("|")
                        j_rot = float(b[1]) if len(b) > 1 else 0.0
                        c_rot = float(b[2]) if len(b) > 2 else j_rot
                    else:
                        parts = buffer.split("JAR_ROT:")[1].split("|")
                        j_rot = float(parts[0])
                        c_rot = float(parts[1].split(":")[1]) if len(parts) > 1 else j_rot
                    sys.stdout.write("!ORI|{:.1f}|{:.1f}\r\n".format(j_rot, c_rot))
                except: pass
            elif buffer == "STICK":
                is_stuck = True
                stuck_freq = coil.frequency
                stuck_duty = coil.duty_cycle
                print("OK:STICK_ACTIVE")
            elif buffer == "RELEASE":
                is_stuck = False
                print("OK:RELEASED")
            elif buffer == "RINGDOWN":
                run_ringdown_test()
            elif buffer == "HYST_SWEEP":
                run_hysteresis_sweep()
            elif buffer == "SAVE":
                save_state()
            elif buffer == "LOAD":
                load_state()
            buffer = ""
        else:
            buffer += char

    # 2. NODAL CALCULATIONS (JAR-native Processing)
    noise = get_substrate_noise()
    
    # Coherence Tracking (Internalized)
    noise_window.append(noise)
    if len(noise_window) > 20: 
        noise_window.pop(0)
        # Simple variance-based coherence
        avg = sum(noise_window) / 20
        var = sum((x - avg) ** 2 for x in noise_window) / 20
        coherence = max(0.01, min(1.0, 1.0 - (var * 10.0)))

    intelligence_depth = (system_bias * coherence * (5.5 if is_overdrive else 1.0)) / 10.0

    # 3. PHYSICAL COIL DRIVE (Strict 28-105 kHz Bandwidth — no synthetic wobble)
    # Map UI bias parameter (0.1 to 400.0) linearly to physical coil frequency 28,000 Hz to 105,000 Hz
    bias_norm = max(0.0, min(1.0, (system_bias - 0.1) / (400.0 - 0.1)))
    drive_freq = 28000.0 + bias_norm * (105000.0 - 28000.0)

    # If overdrive is active, push into the upper 85-105 kHz band
    if is_overdrive:
        drive_freq = max(85000.0, drive_freq + 20000.0)

    drive_freq = int(max(28000, min(105000, drive_freq)))

    # Clean 50% duty cycle square wave (32768 / 65535) so ADC changes reflect the jar, not software wobble
    duty_cycle = 32768

    try:
        if is_stuck:
            # Freeze current state
            coil.frequency = stuck_freq
            coil.duty_cycle = stuck_duty
        else:
            if use_dual:
                if int(time.monotonic() / dual_switch_time) % 2 == 0:
                    coil.frequency = min(1000000, max(1000, freq_a))
                else:
                    coil.frequency = min(1000000, max(1000, freq_b))
            else:
                coil.frequency = drive_freq
            coil.duty_cycle = duty_cycle
    except Exception:
        pass

    # Report the actual physical PWM frequency in Hz (28000 - 105000 Hz)
    reported_freq_hz = float(coil.frequency)
    
    # 4. TELEMETRY STREAM (80Hz)
    if t - last_telemetry > 0.0125:
        seed = random.getrandbits(32)
        seed_hex = "{:08X}".format(seed)
        parity = bin(seed).count('1') % 2
        v_nodal = (noise * 3.3)
        
        # PROTOCOL v150: [!S|SEED|RAW_ADC_NORM|V_NODAL|PARITY|FREQ_HZ|HRATE|COHERENCE|DEPTH]
        sys.stdout.write("!S|{}|{:.8f}|{:.6f}|{}|{:.4f}|{:.4f}|{:.4f}|{:.4f}\r\n".format(
            seed_hex, noise, v_nodal, parity, reported_freq_hz, latest_hrate, coherence, intelligence_depth
        ))
        last_telemetry = t
        
        heartbeat_tick += 1
        blink_div = max(1, int(15 / (system_bias / 20)))
        if heartbeat_tick % blink_div == 0:
            LED.value = not LED.value
            
    time.sleep(0.00001)
```

## Protocol Definition (v150)

### Uplink (Server -> Pi)
- `BIAS:X.X` - Maps linearly from `0.1–400.0` to `28,000–105,000 Hz` PWM at clean 50% duty (`32768`).
- `OVERDRIVE:X` - Pushes drive into the upper `85,000–105,000 Hz` band (`0` or `1`).
- `HRATE:X.X` - Echoed in telemetry field 6.
- `FREQ_A:X` / `FREQ_B:X` / `DUAL:X` - Optional 4 ms dual-tone coil alternation.
- `STICK` - Freezes current PWM frequency and duty cycle (`OK:STICK_ACTIVE`).
- `RELEASE` - Unfreezes the coil (`OK:RELEASED`).
- `RINGDOWN` - Excites the coil for 25 ms, cuts PWM duty to `0`, and burst-samples `GP26` (120 samples).
- `HYST_SWEEP` - Sweeps PWM duty `10% → 90% → 10%` (9 steps, 15 ms dwell, 8-sample average per step).
- `SAVE` / `LOAD` - Persist/restore `system_bias` and `is_overdrive` in Pico NVM.

### Downlink (Pi -> Server)
- Telemetry (`80 Hz`): `!S|SEED|RAW_ADC_NORM|V_NODAL|PARITY|FREQ_HZ|HRATE|COHERENCE|DEPTH`
- Orientation echo: `!ORI|JAR_ROT|COIL_ROT`
- Ring-down capture: `!RD|FREQ_HZ|N|t_us:v,t_us:v,...` (or `ERR:RINGDOWN:<msg>`)
- Hysteresis sweep: `!HYST|FREQ_HZ|UP=pct:v,...|DOWN=pct:v,...` (or `ERR:HYST:<msg>`)
- Status ACK: `OK:STICK_ACTIVE` / `OK:RELEASED`
- Frequency unit: **Hz** (`28000`–`105000` Hz physical coil PWM, not GHz).
