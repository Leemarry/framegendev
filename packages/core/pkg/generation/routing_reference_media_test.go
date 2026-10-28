package generation

import (
	"strings"
	"testing"
)

func TestValidateRequestForRouteAllowsUnknownTypedReferences(t *testing.T) {
	route := ModelRoute{ID: "custom-unknown", Kind: KindVideo, Status: RouteStatusAvailable, ReferenceCapability: "unknown"}
	err := ValidateRequestForRoute(Request{Kind: KindVideo, ReferenceMedia: []ReferenceMedia{{Kind: KindImage, URL: "https://example.test/a.png"}}}, route)
	if err != nil {
		t.Fatalf("error=%v", err)
	}
}

func TestValidateRequestForRouteChecksTypedReferenceKindsAndLimits(t *testing.T) {
	route := ModelRoute{
		ID:                  "custom-video",
		Kind:                KindVideo,
		Status:              RouteStatusAvailable,
		ReferenceCapability: "supported",
		ReferenceKinds:      []Kind{KindImage},
		MaxReferenceImages:  1,
	}
	err := ValidateRequestForRoute(Request{Kind: KindVideo, ReferenceMedia: []ReferenceMedia{
		{Kind: KindImage, URL: "https://example.test/a.png"},
		{Kind: KindImage, URL: "https://example.test/b.png"},
	}}, route)
	if err == nil || !strings.Contains(err.Error(), "at most 1 image") {
		t.Fatalf("error=%v", err)
	}
	err = ValidateRequestForRoute(Request{Kind: KindVideo, ReferenceMedia: []ReferenceMedia{{Kind: KindAudio, URL: "https://example.test/a.mp3"}}}, route)
	if err == nil || !strings.Contains(err.Error(), "does not support audio") {
		t.Fatalf("error=%v", err)
	}
}
