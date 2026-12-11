//go:build !windows && webview

// HRM Viewer in its own window on Mac (WebKit) and Linux (WebKitGTK).
// On Linux this is lib/hrm-viewer-window, started by the "HRM Viewer" launcher; if it can't open a window
// it exits with exitNoWindow and the launcher opens the viewer in the browser instead.
package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	webview "github.com/webview/webview_go"
)

func failJS(msg string) string {
	return `(function(){var f=function(){var b=document.querySelector('.bar');if(b)b.style.display='none';` +
		`var s=document.getElementById('s');if(s)s.textContent='Something went wrong';` +
		`var e=document.getElementById('e');if(e){e.style.display='block';e.textContent=` + jsonStr(msg) + `}};` +
		`if(document.getElementById('e'))f();else window.addEventListener('DOMContentLoaded',f,{once:true})})()`
}

func main() {
	runtime.LockOSThread() // the window has to live on the main thread
	if runtime.GOOS == "linux" && os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
		os.Exit(exitNoWindow)
	}
	if !canShowWindow() {
		os.Exit(exitNoWindow)
	}
	windowed = true
	importPath := importArg()

	var (
		serverMu sync.Mutex
		server   *viewer
		closing  bool
	)
	setupDone := make(chan struct{})
	ready := make(chan string, 1)
	go func() {
		err := setup()
		close(setupDone)
		if err != nil {
			ready <- "HRM Viewer couldn't get ready: " + err.Error()
			return
		}
		serverMu.Lock()
		if closing {
			serverMu.Unlock()
			return
		}
		serverMu.Unlock()
		r := startViewer(importPath, func(v *viewer) {
			serverMu.Lock()
			if closing {
				serverMu.Unlock()
				stopServer(v)
				return
			}
			server = v
			serverMu.Unlock()
		})
		if err := <-r; err != nil {
			ready <- failureText(err)
			return
		}
		ready <- ""
	}()

	w := webview.New(false)
	if w == nil || w.Window() == nil {
		serverMu.Lock()
		closing = true
		s := server
		serverMu.Unlock()
		stopServer(s)
		os.Exit(exitNoWindow)
	}
	defer w.Destroy()
	w.SetTitle(title)
	w.SetSize(1440, 920, webview.HintNone)
	setupWindow(w) // Mac: the menu bar (copy and paste shortcuts, Quit)
	var shownOnce sync.Once
	w.Bind("hrmvShown", func() {
		shownOnce.Do(func() { os.Stdout.WriteString(windowShown + "\n") })
	})
	w.Init(`window.addEventListener("load",function(){try{window.hrmvShown&&window.hrmvShown()}catch(e){}},{once:true})`)

	done := make(chan struct{})
	select {
	case failMsg := <-ready:
		if failMsg != "" {
			w.Init(failJS(failMsg))
			w.SetHtml(splash)
		} else {
			u := currentBase()
			logf("showing %s", u)
			w.Navigate(u)
		}
	default:
		html := splash
		if runtime.GOOS == "darwin" {
			select {
			case <-setupDone:
			default:
				html = strings.Replace(splash, "Starting…", "Getting HRM Viewer ready…", 1)
			}
		}
		w.SetHtml(html)
		go func() {
			t := time.NewTicker(time.Second)
			defer t.Stop()
			n := 0
			for {
				select {
				case <-done:
					return
				case failMsg := <-ready:
					if failMsg != "" {
						js := failJS(failMsg)
						w.Dispatch(func() {
							w.Init(js)
							w.Eval(js)
						})
						return
					}
					u := currentBase()
					logf("showing %s", u)
					w.Dispatch(func() { w.Navigate(u) })
					return
				case <-t.C:
					n++
					if n%4 == 0 && n/4 < len(startMsgs) {
						m := startMsgs[n/4]
						if importPath != "" && n/4 == 2 {
							m = "Loading " + filepath.Base(importPath) + " (this can take a few minutes)…"
						}
						w.Dispatch(func() { w.Eval("var s=document.getElementById('s');if(s)s.textContent=" + jsonStr(m)) })
					}
				}
			}
		}()
	}
	w.Run()
	close(done)
	serverMu.Lock()
	closing = true
	s := server
	serverMu.Unlock()
	stopServer(s)
}
