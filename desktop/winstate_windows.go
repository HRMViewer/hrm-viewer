//go:build windows

// (16.19) The window opens the size and place you left it, maximised or not, instead of always maximised.
// Its placement is read every second while it's open and written to data\window.json when it changes; the next
// start puts it back (if that spot is still on a screen). The first time it opens at 1440 × 920, centred, made
// smaller if the screen is.
package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"time"
	"unsafe"
)

var (
	pGetPlace = user32.NewProc("GetWindowPlacement")
	pSetPlace = user32.NewProc("SetWindowPlacement")
	pIsWindow = user32.NewProc("IsWindow")
	pMonRect  = user32.NewProc("MonitorFromRect")
	pMonWin   = user32.NewProc("MonitorFromWindow")
	pMonInfo  = user32.NewProc("GetMonitorInfoW")
	pMoveWin  = user32.NewProc("MoveWindow")
)

type winRect struct{ L, T, R, B int32 }

type winPlacement struct {
	Length, Flags, ShowCmd uint32
	MinX, MinY, MaxX, MaxY int32
	Normal                 winRect
}

type monInfo struct {
	Size    uint32
	Monitor winRect
	Work    winRect
	Flags   uint32
}

type savedWindow struct {
	X, Y, W, H int32
	Max        bool
}

const (
	swShowNormal      = 1
	swShowMinimized   = 2
	swShowMaximized   = 3
	wpfRestoreToMax   = 2
	monitorDefaultNil = 0
	monitorNearest    = 2
)

func windowStateFile() string { return filepath.Join(appDir, "data", "window.json") }

func getPlacement(h uintptr) (winPlacement, bool) {
	var p winPlacement
	p.Length = uint32(unsafe.Sizeof(p))
	r, _, _ := pGetPlace.Call(h, uintptr(unsafe.Pointer(&p)))
	return p, r != 0
}

// placeWindow shows the window where it was left, or at a size that fits the screen the first time.
func placeWindow(h uintptr) {
	var s savedWindow
	if b, err := os.ReadFile(windowStateFile()); err == nil && json.Unmarshal(b, &s) == nil && s.W >= 400 && s.H >= 300 {
		r := winRect{s.X, s.Y, s.X + s.W, s.Y + s.H}
		if m, _, _ := pMonRect.Call(uintptr(unsafe.Pointer(&r)), monitorDefaultNil); m != 0 { // still on a screen
			p, ok := getPlacement(h)
			if ok {
				p.Normal = r
				p.ShowCmd = swShowNormal
				if s.Max {
					p.ShowCmd = swShowMaximized
				}
				p.Flags = 0
				pSetPlace.Call(h, uintptr(unsafe.Pointer(&p)))
				return
			}
		}
	}
	// first time (or the saved spot is off every screen): 1440 × 920 centred, smaller if the screen is
	m, _, _ := pMonWin.Call(h, monitorNearest)
	var mi monInfo
	mi.Size = uint32(unsafe.Sizeof(mi))
	if m != 0 {
		if r, _, _ := pMonInfo.Call(m, uintptr(unsafe.Pointer(&mi))); r != 0 {
			ww, wh := mi.Work.R-mi.Work.L, mi.Work.B-mi.Work.T
			w, hh := int32(1440), int32(920)
			if w > ww*94/100 {
				w = ww * 94 / 100
			}
			if hh > wh*94/100 {
				hh = wh * 94 / 100
			}
			pMoveWin.Call(h, uintptr(mi.Work.L+(ww-w)/2), uintptr(mi.Work.T+(wh-hh)/2), uintptr(w), uintptr(hh), 1)
		}
	}
	pShow.Call(h, swShowNormal)
}

// keepWindowState writes the window's size, place and whether it's maximised whenever they change, until it closes.
func keepWindowState(h uintptr) {
	var last savedWindow
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for range t.C {
		if ok, _, _ := pIsWindow.Call(h); ok == 0 {
			return
		}
		p, ok := getPlacement(h)
		if !ok {
			continue
		}
		s := savedWindow{X: p.Normal.L, Y: p.Normal.T, W: p.Normal.R - p.Normal.L, H: p.Normal.B - p.Normal.T}
		switch p.ShowCmd {
		case swShowMaximized:
			s.Max = true
		case swShowMinimized:
			s.Max = p.Flags&wpfRestoreToMax != 0 // minimised: remember what it goes back to
		}
		if s == last || s.W < 400 || s.H < 300 {
			continue
		}
		last = s
		if b, err := json.Marshal(s); err == nil {
			tmp := windowStateFile() + ".tmp"
			if os.WriteFile(tmp, b, 0o644) == nil {
				os.Rename(tmp, windowStateFile())
			}
		}
	}
}
