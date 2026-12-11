//go:build !windows && !darwin && webview

package main

/*
#cgo pkg-config: gtk+-3.0
#include <gtk/gtk.h>
#include <pthread.h>
#include <stdlib.h>

// can GTK reach a screen? (DISPLAY can be set while the screen behind it is gone)
static int hrmvCanShow(void) { return gtk_init_check(NULL, NULL) ? 1 : 0; }

// (16.19) the window opens the size and place it was left, maximised or not: GTK reports changes here and the Go side
// saves them (see keepWindowState)
static pthread_mutex_t hrmvMu = PTHREAD_MUTEX_INITIALIZER;
static int hrmvX, hrmvY, hrmvW, hrmvH, hrmvMax, hrmvSeen;
static gboolean hrmvConfigure(GtkWidget *w, GdkEventConfigure *e, gpointer d) {
	pthread_mutex_lock(&hrmvMu);
	int maxed = hrmvMax;
	pthread_mutex_unlock(&hrmvMu);
	if (!maxed) {
		int x, y, ww, wh;
		gtk_window_get_position(GTK_WINDOW(w), &x, &y);
		gtk_window_get_size(GTK_WINDOW(w), &ww, &wh);
		pthread_mutex_lock(&hrmvMu);
		hrmvX = x; hrmvY = y; hrmvW = ww; hrmvH = wh;
		hrmvSeen = 1;
		pthread_mutex_unlock(&hrmvMu);
	}
	return FALSE;
}
static gboolean hrmvWinState(GtkWidget *w, GdkEventWindowState *e, gpointer d) {
	int maxed = (e->new_window_state & GDK_WINDOW_STATE_MAXIMIZED) ? 1 : 0;
	pthread_mutex_lock(&hrmvMu);
	hrmvMax = maxed;
	hrmvSeen = 1;
	pthread_mutex_unlock(&hrmvMu);
	return FALSE;
}
static void hrmvSetup(void *w, const char *icon, int x, int y, int ww, int wh, int max) {
	GtkWindow *win = GTK_WINDOW(w);
	if (icon) gtk_window_set_icon_from_file(win, icon, NULL);
	if (ww >= 400 && wh >= 300) {
		gtk_window_resize(win, ww, wh);
		if (x >= 0 && y >= 0) gtk_window_move(win, x, y);
	}
	pthread_mutex_lock(&hrmvMu);
	hrmvMax = max;
	pthread_mutex_unlock(&hrmvMu);
	if (max) gtk_window_maximize(win);
	g_signal_connect(win, "configure-event", G_CALLBACK(hrmvConfigure), NULL);
	g_signal_connect(win, "window-state-event", G_CALLBACK(hrmvWinState), NULL);
}
static int hrmvGetState(int *o) {
	pthread_mutex_lock(&hrmvMu);
	o[0] = hrmvX; o[1] = hrmvY; o[2] = hrmvW; o[3] = hrmvH; o[4] = hrmvMax;
	int seen = hrmvSeen;
	pthread_mutex_unlock(&hrmvMu);
	return seen;
}
*/
import "C"

import (
	"encoding/json"
	"os"
	"path/filepath"
	"time"
	"unsafe"

	webview "github.com/webview/webview_go"
)

func canShowWindow() bool { return C.hrmvCanShow() == 1 }

func setupWindow(w webview.WebView) {
	p := w.Window()
	if p == nil {
		return
	}
	var icon *C.char
	if self, err := os.Executable(); err == nil {
		for _, c := range []string{filepath.Join(filepath.Dir(self), "..", "hrm-viewer.png"), filepath.Join(filepath.Dir(self), "hrm-viewer.png")} {
			if exists(c) {
				icon = C.CString(c)
				defer C.free(unsafe.Pointer(icon))
				break
			}
		}
	}
	var st savedWindow
	if b, err := os.ReadFile(windowStateFile()); err == nil {
		json.Unmarshal(b, &st)
	}
	if st.W < 400 || st.H < 300 {
		st = savedWindow{X: -1, Y: -1}
	}
	max := 0
	if st.Max {
		max = 1
	}
	C.hrmvSetup(p, icon, C.int(st.X), C.int(st.Y), C.int(st.W), C.int(st.H), C.int(max))
	go keepWindowState()
}

type savedWindow struct {
	X, Y, W, H int
	Max        bool
}

// kept with the person's settings, not in the app folder (which can be read-only or replaced by an update)
func windowStateFile() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	return filepath.Join(dir, "HRM Viewer", "window.json")
}

func keepWindowState() {
	var last savedWindow
	var o [5]C.int
	path := windowStateFile()
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for range t.C {
		if C.hrmvGetState(&o[0]) == 0 {
			continue
		}
		s := savedWindow{X: int(o[0]), Y: int(o[1]), W: int(o[2]), H: int(o[3]), Max: o[4] != 0}
		if s == last || s.W < 400 || s.H < 300 {
			continue
		}
		last = s
		if b, err := json.Marshal(s); err == nil {
			os.MkdirAll(filepath.Dir(path), 0o755)
			tmp := path + ".tmp"
			if os.WriteFile(tmp, b, 0o644) == nil {
				os.Rename(tmp, path)
			}
		}
	}
}
