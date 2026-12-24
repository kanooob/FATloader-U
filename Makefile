# Makefile alternatif pour devkitPPC + WUT + libmocha (SimVer v0.11.2)
ifeq ($(strip $(DEVKITPRO)),)
$(error "Definissez DEVKITPRO dans votre environnement (ex: export DEVKITPRO=/opt/devkitpro)")
endif

include $(DEVKITPRO)/wut/share/wut_rules

TARGET      := fatloader_u
SOURCES     := src src/fs src/launcher src/ui
INCLUDES    := src
LIBDIRS     := $(WUT_ROOT)/usr $(PORTLIBS)
CFLAGS      := -O2 -Wall -Wextra $(MACHDEP)
CXXFLAGS    := $(CFLAGS) -std=gnu++20
LIBS        := -lmocha -lwut -lm

ifeq ($(strip $(BUILD)),)
export BUILD := build
endif

CFILES      := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.c))
CPPFILES    := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.cpp))
OFILES      := $(CPPFILES:.cpp=.o) $(CFILES:.c=.o)

all: fatloader_u.wuhb

fatloader_u.wuhb: $(TARGET).rpx
	@wuhbtool $< $@ --name="FATLoader U" --short-name="FATLoader U" --author="FATLoader U"

$(TARGET).rpx: $(OFILES)
	@$(CXX) $(LDFLAGS) $(OFILES) $(LIBS) -o $(TARGET).elf
	@elf2rpl $(TARGET).elf $@

clean:
	rm -f $(OFILES) $(TARGET).elf $(TARGET).rpx fatloader_u.wuhb
