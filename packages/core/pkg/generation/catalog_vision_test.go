package generation

import "testing"

// 风格反推这类功能要靠 VisionCapable 挑路由，标错就会在运行时才炸。
func TestVisionCapableMarksOnlyMultimodalTextRoutes(t *testing.T) {
	cases := []struct {
		routeID string
		want    bool
	}{
		{RouteOfficialGPT55Text, true},
		{RouteOpenRouterGPT54Text, true},
		{RouteDMXGPT41MiniText, true},
		{RouteOfficialGemini35FlashText, true},
		{RouteOpenRouterGemini31ProText, true},
		{RouteDMXGemini31FlashLiteText, true},
		{RouteOfficialDeepSeekV4ProText, false},
		{RouteOfficialMiniMaxM3Text, false},
		// 出图路由能吃参考图，但那是 SupportsReferenceURLs，不是「能读图」。
		{RouteOfficialNanoBanana31, false},
	}

	for _, test := range cases {
		route, ok := FindRoute(test.routeID)
		if !ok {
			t.Fatalf("route %q not found", test.routeID)
		}
		if route.VisionCapable != test.want {
			t.Errorf("%s: VisionCapable = %v, want %v", test.routeID, route.VisionCapable, test.want)
		}
	}
}

func TestVisionCapableRoutesAreTextRoutes(t *testing.T) {
	visionRoutes := 0
	for _, route := range Routes() {
		if !route.VisionCapable {
			continue
		}
		visionRoutes++
		if route.Kind != KindText {
			t.Errorf("%s: VisionCapable on non-text route kind %q", route.ID, route.Kind)
		}
		if route.FamilyID != FamilyGPTText && route.FamilyID != FamilyGeminiText {
			t.Errorf("%s: unexpected vision family %q", route.ID, route.FamilyID)
		}
	}
	if visionRoutes == 0 {
		t.Fatal("no vision-capable route was found; style reverse would have nothing to call")
	}
}
