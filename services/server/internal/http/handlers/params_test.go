package handlers

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func newQueryContext(query string) *gin.Context {
	context, _ := gin.CreateTestContext(httptest.NewRecorder())
	context.Request = httptest.NewRequest("GET", "/?"+query, nil)
	return context
}

func TestIncludeProjectAssetsQuery(t *testing.T) {
	for _, testCase := range []struct {
		query string
		want  bool
	}{
		{query: "", want: true},
		{query: "includeAssets=true", want: true},
		{query: "includeAssets=false", want: false},
		{query: "includeAssets=0", want: false},
		{query: "includeAssets=off", want: false},
		{query: "includeAssets=whatever", want: true},
	} {
		if got := includeProjectAssets(newQueryContext(testCase.query)); got != testCase.want {
			t.Fatalf("includeProjectAssets(%q) = %v, want %v", testCase.query, got, testCase.want)
		}
	}
}

func TestIncludeDocumentContentQuery(t *testing.T) {
	if !includeDocumentContent(newQueryContext("")) {
		t.Fatal("document bodies should be included by default")
	}
	if includeDocumentContent(newQueryContext("includeContent=false")) {
		t.Fatal("includeContent=false should drop document bodies")
	}
}
